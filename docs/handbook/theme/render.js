/* Runs in the book's page (tools/src/handbook/build.ts): draws the diagrams, then lays the pages
   out with Paged.js. ?screen skips the pages: one long page, quicker while writing. */
/* global mermaid, PagedPolyfill */

const SVG = 'http://www.w3.org/2000/svg';

/* A white box under every label that sits on a line: the labels of arrows (flowcharts, states,
   ER relations), the messages of sequence diagrams and the names beside a Gantt bar. Mermaid's own
   box under an arrow's label is grey and measured narrower than a label of several words, so it
   goes, and the new box is measured on the text as drawn, in the book's font. */
function backLabels() {
  const back = (text, parent) => {
    if (!text.textContent.trim()) return;
    const box = text.getBBox();
    const rect = document.createElementNS(SVG, 'rect');
    rect.setAttribute('class', 'label-back');
    rect.setAttribute('x', String(box.x - 4));
    rect.setAttribute('y', String(box.y - 1.5));
    rect.setAttribute('width', String(box.width + 8));
    rect.setAttribute('height', String(box.height + 3));
    rect.setAttribute('rx', '2');
    // Mermaid's styles give an arrow label's rect a grey fill at half opacity: the inline style wins
    rect.setAttribute('style', 'fill: #ffffff; opacity: 1; stroke: none');
    const transform = text.getAttribute('transform');
    if (transform) rect.setAttribute('transform', transform);
    parent.insertBefore(rect, text);
  };
  for (const label of document.querySelectorAll('figure.diagram .edgeLabel .label > g')) {
    label.querySelector(':scope > rect.background')?.remove();
    const text = label.querySelector(':scope > text');
    if (text) back(text, label);
  }
  // Messages and the conditions of opt/alt/loop (lifelines cross them), the names a Gantt chart
  // writes beside a short bar (its grid lines cross them)
  const across = [
    'text.messageText',
    'text.loopText',
    'text.taskTextOutsideLeft',
    'text.taskTextOutsideRight',
  ]
    .map((name) => `figure.diagram ${name}`)
    .join(', ');
  for (const text of document.querySelectorAll(across)) back(text, text.parentNode);
  // The frame of an opt/alt/loop is drawn before the lifelines, which would run over its
  // conditions and their boxes: the frame goes on top (its lines have no fill)
  const frames = new Set();
  for (const text of document.querySelectorAll(
    'figure.diagram text.loopText, figure.diagram text.sectionTitle'
  )) {
    if (!text.classList.contains('loopText')) back(text, text.parentNode);
    frames.add(text.parentNode);
  }
  for (const frame of frames) frame.parentNode.appendChild(frame);
}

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
      edgeLabelBackground: '#ffffff',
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
  backLabels();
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
