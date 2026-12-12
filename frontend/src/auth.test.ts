import { authFetch, getSession, setTokenGetter } from './auth';

describe('auth', () => {
  const fetchMock = vi.fn();

  beforeEach(() => {
    fetchMock.mockReset();
    setTokenGetter(null);
    vi.stubGlobal('fetch', fetchMock);
  });

  afterEach(() => {
    setTokenGetter(null);
    vi.unstubAllGlobals();
  });

  describe('authFetch', () => {
    it('attaches Authorization Bearer header when Clerk token getter returns a token', async () => {
      setTokenGetter(async () => 'clerk_jwt_123');
      fetchMock.mockResolvedValue({ ok: true, status: 200 });

      await authFetch('/api/palette');
      expect(fetchMock).toHaveBeenCalledTimes(1);
      const [url, init] = fetchMock.mock.calls[0];
      expect(url).toBe('/api/palette');
      expect((init.headers as Headers).get('Authorization')).toBe('Bearer clerk_jwt_123');
    });

    it('passes through without extra headers when no token is available', async () => {
      fetchMock.mockResolvedValue({ ok: true, status: 200 });
      await authFetch('/api/palette');
      expect(fetchMock).toHaveBeenCalledWith('/api/palette');
    });
  });

  describe('getSession', () => {
    it('returns the signed-in user from GET /api/auth/me', async () => {
      const user = { email: 'jonas@mif.stud.vu.lt', role: 'user' as const };
      fetchMock.mockResolvedValue({
        ok: true,
        status: 200,
        json: async () => ({ success: true, user }),
      });

      await expect(getSession()).resolves.toEqual(user);
      expect(fetchMock).toHaveBeenCalledWith('/api/auth/me');
    });

    it('returns anonymous for 401', async () => {
      fetchMock.mockResolvedValue({ ok: false, status: 401 });
      await expect(getSession()).resolves.toBe('anonymous');
    });

    it('returns denied code for 403', async () => {
      fetchMock.mockResolvedValue({
        ok: false,
        status: 403,
        json: async () => ({ success: false, code: 'banned', error: 'Blocked' }),
      });
      await expect(getSession()).resolves.toEqual({ denied: 'banned' });
    });

    it('throws for server errors or malformed answers', async () => {
      fetchMock.mockResolvedValue({ ok: false, status: 500 });
      await expect(getSession()).rejects.toThrow('Could not load the session');

      fetchMock.mockResolvedValue({ ok: true, status: 200, json: async () => ({ success: true }) });
      await expect(getSession()).rejects.toThrow('The session from the server is invalid');
    });
  });
});
