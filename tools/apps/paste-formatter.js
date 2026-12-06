// paste-formatter.js — coller un texte brut, le voir mis en page, l'emporter.
//
// C'est l'outil de la page /screenplay-formatter-google-docs. Il n'a pas de
// parseur à lui : le texte passe par parse-fountain.js, les blocs par docx.js,
// comme dans le convertisseur. Le .docx qui sort est donc le même, avec les
// indentations que l'add-on et l'extension reconnaissent.
//
// La seule chose ajoutée ici est une remise en forme du texte AVANT lecture.
// Fountain lit le type d'une ligne dans les lignes vides qui l'entourent, et
// quelqu'un qui colle un brouillon n'en met pas toujours. On rend donc ces
// lignes vides là où les prédicats du moteur disent sans ambiguïté qu'un
// élément commence : une tête de scène, une transition, un nom de personnage.
//
// Rien ne quitte la page : aucun envoi, aucun compteur. (track.js n'est pas
// branché : la liste des outils est fermée côté serveur et cette page n'y est
// pas.)

import { parseFountain } from '../engine/parse-fountain.js';
import { buildDocx } from '../engine/docx.js';
import { buildFountain } from '../engine/write-fountain.js';
import {
  INDENTS,
  withBlankLines,
  calculateScores,
  getTypeFromScores,
  isSceneHeading,
  isTransitionLoose,
  isAllCaps,
  hasLowercase,
  cleanText
} from '../engine/screenplay.js';
import { warningText } from '../engine/messages.js';

export const SAMPLE = [
  'INT. LIGHTHOUSE KITCHEN - NIGHT',
  '',
  'Rain hammers the window. NORA, 60s, mends a fishing net at the table.',
  '',
  'A knock at the door. She does not look up.',
  '',
  'NORA',
  "It's open.",
  '',
  'TOBY, 12, steps in, soaked, holding a jar with something glowing inside.',
  '',
  'TOBY',
  '(whispering)',
  'I think it followed me home.',
  '',
  'CUT TO:'
].join('\n');

const PAGE_FORMAT = 'US';
const PREVIEW_LIMIT = 600;
const DOCX_MIME = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';

// ============================================
// Du texte collé aux blocs
// ============================================

const FORCED = /^[!.@>~#=(\[]/;

function isLooseTransitionLine(text) {
  return isAllCaps(text) && isTransitionLoose(text);
}

/**
 * Un nom de personnage collé sous la ligne d'avant. C'est le barème du moteur
 * qui tranche (il écarte « BANG », « SILENCE. », les lignes trop longues), avec
 * deux précautions de plus parce qu'ici on coupe une réplique en deux si on se
 * trompe : pas de ponctuation finale, et une suite qui n'est pas en capitales.
 */
function isCueLine(text, next) {
  if (!next || FORCED.test(text) || text.length > 40) return false;
  if (!isAllCaps(text) || /[.!?,;:…\-–—]$/.test(text) || /^[A-Za-z ]+:/.test(text)) return false;
  if (!hasLowercase(next) || isSceneHeading(next)) return false;
  return getTypeFromScores(calculateScores(text, null, next)) === 'CHARACTER';
}

/**
 * Rend au texte les lignes vides que Fountain attend. Ne retire rien, ne
 * réécrit aucune ligne.
 * @param {string} source
 * @returns {string}
 */
export function normalizePaste(source) {
  const lines = String(source || '').replace(/\r\n?/g, '\n').split('\n');
  const out = [];

  for (let i = 0; i < lines.length; i++) {
    const text = cleanText(lines[i]);
    const next = i + 1 < lines.length ? cleanText(lines[i + 1]) : '';
    const prevBlank = out.length === 0 || !cleanText(out[out.length - 1]);
    const transition = Boolean(text) && isLooseTransitionLine(text);

    if (text && !prevBlank && (isSceneHeading(text) || transition || isCueLine(text, next))) out.push('');
    out.push(lines[i]);
    if (transition && next) out.push('');
  }

  return out.join('\n');
}

/**
 * @param {string} source le texte de la zone de saisie
 * @returns {{blocks: {type: string, text: string}[], titlePage: Object|null, warnings: Object[]}}
 */
export function formatPaste(source) {
  let parsed;
  try {
    parsed = parseFountain(normalizePaste(source));
  } catch (error) {
    // Une zone vide n'est pas une erreur ici, c'est l'état de départ.
    if (error && error.code === 'empty-file') return { blocks: [], titlePage: null, warnings: [] };
    throw error;
  }

  // Une tête de scène et un nom de personnage s'écrivent en capitales. On le
  // fait dans les blocs, pas en CSS, pour que le .docx dise la même chose que
  // l'aperçu.
  const blocks = parsed.blocks.map((block) =>
    block.type === 'SCENE_HEADING' || block.type === 'CHARACTER'
      ? { type: block.type, text: block.text.toUpperCase() }
      : block
  );

  return { blocks, titlePage: parsed.titlePage || null, warnings: parsed.warnings || [] };
}

/** Le .docx, celui que fabriquent les autres outils. */
export function docxFor(result) {
  return buildDocx(result.blocks, { pageFormat: PAGE_FORMAT, titlePage: result.titlePage });
}

export function fountainFor(result) {
  return buildFountain(result.blocks, { titlePage: result.titlePage });
}

/**
 * Ce que l'aperçu affiche, paragraphe par paragraphe : les blocs, les lignes
 * vides que docx.js intercale, et les retraits en pouces.
 */
export function previewRows(blocks) {
  const indents = INDENTS[PAGE_FORMAT];
  return withBlankLines(blocks).map((block) => {
    if (block.type === 'BLANK') return { type: 'BLANK', text: '', left: 0, right: 0, align: 'left', bold: false };
    const indent = indents[block.type] || indents.ACTION;
    return {
      type: block.type,
      text: block.text,
      left: indent.left / 72,
      right: indent.right / 72,
      align: block.type === 'TRANSITION' ? 'right' : 'left',
      bold: block.type === 'SCENE_HEADING'
    };
  });
}

export function fileNameFor(result) {
  const title = result.titlePage && result.titlePage.title ? String(result.titlePage.title) : '';
  const clean = title.replace(/[\\/:*?"<>|\u0000-\u001F]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 80);
  return clean || 'screenplay';
}

// ============================================
// La page
// ============================================

function mount() {
  const input = document.querySelector('#pf-input');
  const sheet = document.querySelector('#pf-sheet');
  if (!input || !sheet) return;

  const downloadButton = document.querySelector('#pf-download');
  const copyButton = document.querySelector('#pf-copy');
  const clearButton = document.querySelector('#pf-clear');
  const note = document.querySelector('#pf-note');
  const status = document.querySelector('#pf-status');

  let result = { blocks: [], titlePage: null, warnings: [] };
  let timer = null;

  const paragraph = (className, text) => {
    const p = document.createElement('p');
    p.className = className;
    p.textContent = text;
    return p;
  };

  function renderTitlePage(fragment, titlePage) {
    // Les mêmes lignes que docx.js pose sur la page de titre.
    fragment.appendChild(paragraph('pf-line pf-center pf-bold', String(titlePage.title || 'UNTITLED').toUpperCase()));
    fragment.appendChild(paragraph('pf-line pf-blank', ''));
    fragment.appendChild(paragraph('pf-line pf-center', 'Written by'));
    const author = titlePage.author || titlePage.credit;
    if (author) {
      fragment.appendChild(paragraph('pf-line pf-blank', ''));
      fragment.appendChild(paragraph('pf-line pf-center', author));
    }
    fragment.appendChild(paragraph('pf-page-break', 'The script starts on the next page.'));
  }

  function render() {
    try {
      result = formatPaste(input.value);
    } catch (error) {
      console.error(error);
      result = { blocks: [], titlePage: null, warnings: [] };
    }

    const empty = result.blocks.length === 0;
    const fragment = document.createDocumentFragment();

    if (empty) {
      fragment.appendChild(paragraph('pf-empty', 'Your formatted page appears here as you type.'));
    } else {
      if (result.titlePage) renderTitlePage(fragment, result.titlePage);
      const rows = previewRows(result.blocks);
      for (const row of rows.slice(0, PREVIEW_LIMIT)) {
        const p = paragraph(`pf-line pf-${row.type.toLowerCase().replace('_', '-')}`, row.text);
        if (row.left) p.style.marginLeft = `calc(var(--pf-in) * ${row.left.toFixed(4)})`;
        if (row.right) p.style.marginRight = `calc(var(--pf-in) * ${row.right.toFixed(4)})`;
        if (row.align === 'right') p.classList.add('pf-right');
        if (row.bold) p.classList.add('pf-bold');
        fragment.appendChild(p);
      }
      if (rows.length > PREVIEW_LIMIT) {
        fragment.appendChild(paragraph('pf-page-break', 'The preview stops here. The file you download holds the whole script.'));
      }
    }

    sheet.replaceChildren(fragment);
    sheet.classList.toggle('is-empty', empty);
    downloadButton.disabled = empty;
    if (copyButton) copyButton.disabled = empty;

    const warnings = result.warnings.map(warningText).filter(Boolean);
    note.textContent = warnings.join(' ');
    note.hidden = warnings.length === 0;
  }

  function schedule() {
    clearTimeout(timer);
    // Un scénario entier collé d'un coup ne doit pas être relu à chaque touche.
    timer = setTimeout(render, input.value.length > 20000 ? 250 : 60);
  }

  function say(message) {
    status.textContent = message;
    status.hidden = !message;
  }

  function download() {
    if (!result.blocks.length) return;
    const blob = new Blob([docxFor(result)], { type: DOCX_MIME });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${fileNameFor(result)}.docx`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    say('Your file is downloaded. Open it in Word, or upload it to Google Drive and open it with Google Docs.');
  }

  async function copyFountain() {
    if (!result.blocks.length) return;
    const text = fountainFor(result);
    let copied = false;
    try {
      await navigator.clipboard.writeText(text);
      copied = true;
    } catch {
      // Pas de presse-papiers asynchrone (page non sécurisée, vieux navigateur) :
      // on passe par une zone de texte le temps d'un copier.
      const helper = document.createElement('textarea');
      helper.value = text;
      helper.setAttribute('readonly', '');
      helper.style.position = 'fixed';
      helper.style.opacity = '0';
      document.body.appendChild(helper);
      helper.select();
      try { copied = document.execCommand('copy'); } catch { copied = false; }
      helper.remove();
    }
    say(copied
      ? 'The Fountain text is in your clipboard.'
      : 'Your browser did not allow the copy. Select the text on the left and copy it from there.');
  }

  input.addEventListener('input', () => { say(''); schedule(); });
  downloadButton.addEventListener('click', download);
  if (copyButton) copyButton.addEventListener('click', copyFountain);
  clearButton.addEventListener('click', () => {
    input.value = '';
    say('');
    render();
    input.focus();
  });

  // Le navigateur garde parfois le texte d'une visite précédente : on ne
  // l'écrase pas, l'exemple ne sert qu'à une zone vide.
  if (!input.value.trim()) input.value = SAMPLE;
  render();

  // L'encart « continuez dans Google Docs ou Word » après un téléchargement.
  // Il ne fait aucun envoi : il ajoute une carte sous l'outil, une fois.
  import('./bridge.js').catch(() => {});
}

if (typeof document !== 'undefined') {
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', mount, { once: true });
  else mount();
}
