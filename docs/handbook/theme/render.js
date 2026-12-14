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
      xyChart: {
        plotColorPalette: '#7a003f, #ff99aa, #00a2e8, #22b14c, #ff7f27, #a349a4',
        backgroundColor: '#ffffff',
      },
      pie1: '#7a003f',
      pie2: '#ff99aa',
      pie3: '#00a2e8',
      pie4: '#22b14c',
      pie5: '#ffc90e',
      pie6: '#a349a4',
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
  // Mermaid's parse errors are plain objects: their message and the text of the diagram
  const text = error && (error.message || error.str);
  window.handbookError = text ? String(text) : JSON.stringify(error);
  console.error(error);
});
