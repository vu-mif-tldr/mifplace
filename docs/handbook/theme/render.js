/* Runs in the book's page (tools/src/handbook/build.ts): draws the diagrams, then lays the pages
   out with Paged.js. ?screen skips the pages: one long page, quicker while writing. */
/* global mermaid, PagedPolyfill */
(async () => {
  mermaid.initialize({
    startOnLoad: false,
    theme: 'base',
    securityLevel: 'strict',
    fontFamily: 'Inter, sans-serif',
    themeVariables: {
      fontFamily: 'Inter, sans-serif',
      fontSize: '13px',
      primaryColor: '#fbeef4',
      primaryBorderColor: '#7a003f',
      primaryTextColor: '#2b0016',
      secondaryColor: '#f3f3f3',
      tertiaryColor: '#ffffff',
      lineColor: '#5c0030',
      textColor: '#2b0016',
      noteBkgColor: '#fff7d6',
      noteBorderColor: '#c9a400',
      actorBkg: '#fbeef4',
      actorBorder: '#7a003f',
      signalColor: '#2b0016',
      clusterBkg: '#fdf7fa',
      clusterBorder: '#d9a6bf',
    },
    flowchart: { htmlLabels: false, curve: 'basis' },
    sequence: { mirrorActors: false },
  });
  await document.fonts.ready;
  await mermaid.run({ querySelector: 'pre.mermaid' });
  if (!new URLSearchParams(location.search).has('screen')) {
    await PagedPolyfill.preview();
  }
  window.handbookReady = true;
})().catch((error) => {
  window.handbookError = String(error && error.stack ? error.stack : error);
  console.error(error);
});
