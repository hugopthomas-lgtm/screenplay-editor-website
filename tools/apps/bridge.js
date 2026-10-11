// bridge.js — le pont entre un outil gratuit et le produit.
//
// Mesuré le 11/10/2026 : en trente jours, 63 résultats emportés et zéro
// départ vers le produit. Le seul lien vers l'extension était dans le pied de
// page. L'outil vient de rendre service, c'est le moment de dire que la même
// chose existe pendant qu'on écrit : l'encart apparaît sous le résultat, une
// seule fois par visite. Ses liens sont comptés en to_product par track.js.

const CWS = 'https://chromewebstore.google.com/detail/scrrrr-screenplay-editor/cgnainjnmiaimmeephomhkhpcjahmfln';
const SKIP = /^\/(word|tools)\/?$/;

let shown = false;

function show(from) {
  if (shown || SKIP.test(location.pathname)) return;
  shown = true;
  const card = document.createElement('div');
  card.className = 'bridge';
  card.innerHTML = `
    <h3>Keep writing it in Google Docs or Word</h3>
    <p>This tool did one job, once. Screenplay Editor does it on every line while you write: type a scene heading, press Enter, and you are already on the action line. It is free to start, and your script stays in your own documents.</p>
    <div class="bridge-actions">
      <a class="cta-button" href="${CWS}" target="_blank" rel="noopener">Add to Chrome, it's free</a>
      <a class="cta-quiet" href="/word/">Get it for Word</a>
    </div>`;
  const section = from.closest('section') || document.querySelector('main') || document.body;
  section.appendChild(card);
}

document.addEventListener(
  'click',
  (event) => {
    const done = event.target.closest && event.target.closest('#download, [data-track-done]');
    if (done) setTimeout(() => show(done), 400);
  },
  true
);
