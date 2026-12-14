#!/usr/bin/env bash
# MP-163: what address does Cloudflare see for a page on this network, and how many pages may
# share it? Run it on a laptop (macOS or Linux) on eduroam or another campus network, once in
# each place you measure (docs/load-test.md, "Measuring the campus networks"):
#
#   bash tools/load/eduroam.sh "<place, e.g. Naugarduko 24, room 103>"
#
# It asks only https://vu.place/cdn-cgi/trace (Cloudflare's own page: the address it sees, its
# data center) and whois for the public IPv4 address. It prints what it found and appends one
# line to data/load/eduroam.csv (ignored by git); the file stays on this machine.
#
#   N=40 bash tools/load/eduroam.sh "…"   more connections for the NAT check (default 20)
set -uo pipefail

PLACE="${1:-}"
N="${N:-20}"
TRACE=https://vu.place/cdn-cgi/trace
ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
OUT="$ROOT/data/load/eduroam.csv"

field() { sed -n "s/^$1=//p"; }

# The trace over one family (4, 6) or the default one, as a browser picks it; nothing if that
# family does not reach Cloudflare. curl -6 on macOS may still connect over IPv4 (to
# ::ffff:<IPv4>), so an "IPv6" answer without a colon does not count.
trace() {
  local text ip
  text="$(curl ${1:+"-$1"} -fs --max-time 8 "$TRACE" || true)"
  ip="$(field ip <<<"$text")"
  if [[ ${1:-} == 6 && $ip != *:* ]] || [[ ${1:-} == 4 && $ip == *:* ]]; then return; fi
  echo "$text"
}

# The network: its name and the addresses of this machine on it (an IPv6 one only if global:
# not fe80::, not fc00::/7, which do not reach the internet)
os="$(uname -s)"
ssid='' local4='' local6=''
if [[ $os == Darwin ]]; then
  iface="$(route -n get default 2>/dev/null | awk '/interface:/ {print $2}')"
  # macOS hides the name of the Wi-Fi from programs without the location permission: then
  # "<redacted>" or nothing, and the place given above has to say it
  ssid="$(ipconfig getsummary "${iface:-en0}" 2>/dev/null | awk -F ' SSID : ' '/ SSID : / {print $2; exit}')"
  local4="$(ipconfig getifaddr "${iface:-en0}" 2>/dev/null || true)"
  local6="$(ifconfig "${iface:-en0}" 2>/dev/null | awk '/inet6 / && $2 !~ /^(fe80|f[cd])/ && !/temporary/ {print $2; exit}')"
else
  iface="$(ip route show default 2>/dev/null | awk '{print $5; exit}')"
  ssid="$( (iwgetid -r || nmcli -t -f active,ssid dev wifi | sed -n 's/^yes://p') 2>/dev/null | head -1)"
  local4="$(ip -4 -o addr show dev "${iface:-}" 2>/dev/null | awk '{print $4; exit}' | cut -d/ -f1)"
  local6="$(ip -6 -o addr show dev "${iface:-}" scope global 2>/dev/null | awk '$4 !~ /^f[cd]/ {print $4; exit}' | cut -d/ -f1)"
fi
private4=no
[[ $local4 =~ ^(10\.|172\.(1[6-9]|2[0-9]|3[01])\.|192\.168\.|100\.(6[4-9]|[7-9][0-9]|1[01][0-9]|12[0-7])\.) ]] && private4=yes

echo "Place:   ${PLACE:-not given}"
echo "Network: ${ssid:-name unknown} on ${iface:-?}; this machine ${local4:-no IPv4}${local4:+ (private: $private4)}, ${local6:-no global IPv6}"

default="$(trace)"
t4="$(trace 4)"
t6="$(trace 6)"
[[ -n $default$t4$t6 ]] || { echo "vu.place/cdn-cgi/trace does not answer: no internet, or a captive portal?"; exit 1; }
ip_default="$(field ip <<<"$default")"
ip4="$(field ip <<<"$t4")"
ip6="$(field ip <<<"$t6")"
colo="$(field colo <<<"${default:-$t4}")"
family=IPv4
[[ $ip_default == *:* ]] && family=IPv6

net64=''
if [[ -n $ip6 ]]; then
  net64="$(python3 -c 'import ipaddress,sys; print(ipaddress.ip_network(sys.argv[1] + "/64", strict=False))' "$ip6" 2>/dev/null || true)"
fi

echo
echo "Cloudflare (data center ${colo:-?}) sees:"
echo "  by default (as a browser): $ip_default, $family"
echo "  over IPv4:                 ${ip4:-no IPv4}"
echo "  over IPv6:                 ${ip6:-no IPv6}${net64:+ (its /64: $net64)}"

# The NAT: do new connections from this one machine leave from one address or from several?
# (One device's connections usually keep one address; other devices may get others. Compare
# the address across devices and places too.)
seen=()
if [[ -n $ip4 ]]; then
  printf '\nIPv4 over %s new connections: ' "$N"
  for _ in $(seq 1 "$N"); do
    ip="$(curl -4 -fs --max-time 5 "$TRACE" | field ip)"
    [[ -z $ip || $ip == *:* ]] && continue
    [[ " ${seen[*]-} " == *" $ip "* ]] || seen+=("$ip")
  done
  echo "${#seen[@]} address(es): ${seen[*]-}"
fi

# Whose address it is, and how large the block it comes from
netblock='' netname='' origin=''
if [[ -n $ip4 ]] && command -v whois >/dev/null; then
  who="$(whois "$ip4" 2>/dev/null || true)"
  netblock="$(awk -F': *' 'tolower($1) ~ /^(inetnum|netrange|cidr)$/ {print $2; exit}' <<<"$who")"
  netname="$(awk -F': *' 'tolower($1) ~ /^(netname|orgname)$/ {print $2; exit}' <<<"$who")"
  origin="$(awk -F': *' 'tolower($1) ~ /^(origin|originas)$/ {print $2; exit}' <<<"$who")"
  echo "whois $ip4: ${netname:-?}, ${netblock:-block unknown}${origin:+, $origin}"
fi

mkdir -p "$(dirname "$OUT")"
[[ -f $OUT ]] || echo 'time,place,network,this_ipv4,private,this_ipv6,default_family,default_ip,ipv4,ipv4_addresses,ipv6,ipv6_64,colo,netname,netblock,origin' >"$OUT"
csv() { local v="${1//\"/\"\"}"; printf '"%s"' "$v"; }
{
  csv "$(date '+%Y-%m-%d %H:%M')"
  for v in "$PLACE" "$ssid" "$local4" "$private4" "$local6" "$family" "$ip_default" "$ip4" "${seen[*]-}" "$ip6" "$net64" "$colo" "$netname" "$netblock" "$origin"; do
    printf ','
    csv "$v"
  done
  echo
} >>"$OUT"
echo
echo "Appended to ${OUT#"$ROOT"/}"
