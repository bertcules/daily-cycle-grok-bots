/**
 * Daily Cycle - Grok Bots (Google version)  ·  script version 1
 *
 * The whole app runs inside your own Google account, so there is nothing to install on your PC.
 *  - It shows the Daily Cycle clock as a private web page only you can open (Deploy > Web app,
 *    Execute as: Me, Who has access: Only myself).
 *  - Your edits are kept in this script's storage in your Google account, so clearing your browser
 *    loses nothing.
 *  - Every Save also rewrites your private Google Doc "Daily Cycle - Grok Bot instructions (private)",
 *    which your Grok Bots read on their daily routine.
 *  - The Update button can fetch a newer page from github.com/bertcules/daily-cycle-grok-bots. That page
 *    never holds names, tasks or anything from your account: your data stays here.
 */
var SCRIPT_VERSION = 1;
var DOC_TITLE = 'Daily Cycle - Grok Bot instructions (private)';
var UPDATE_URL = 'https://raw.githubusercontent.com/bertcules/daily-cycle-grok-bots/main/web/version.json';
var SEED = /*TSDC_SEED*/null;   // your starting clock (filled in only in the copy made for you)

// ---------- the page
function doGet() {
  var page = pageHtml_();
  var data = getData_();
  var json = JSON.stringify(data).replace(/</g, '\\u003c').replace(/\u2028/g, '\\u2028').replace(/\u2029/g, '\\u2029');
  page = page.replace('/*TSDC_DATA*/null', json);
  return HtmlService.createHtmlOutput(page)
    .setTitle('Daily Cycle - Grok Bots')
    .addMetaTag('viewport', 'width=device-width, initial-scale=1');
}

// The page in use: an installed update if there is one, else the Page file in this project,
// else (if you only pasted Code.gs) the newest page from GitHub, saved for next time.
function pageHtml_() {
  var up = readBig_('PAGE'), file = '';
  try { file = HtmlService.createHtmlOutputFromFile('Page').getContent(); } catch (x) {}
  if (up && (!file || !newer_(verOf_(file), verOf_(up)))) return up;   // a pasted Page newer than the update wins
  if (file) return file;
  var r = installUpdate();
  if (r.ok) return readBig_('PAGE');
  return '<!DOCTYPE html><p style="font:16px sans-serif;padding:24px">The Daily Cycle page could not be loaded: ' +
    String(r.message).replace(/[<&]/g, '') + '. Add the Page file to this script, or try again in a minute.</p>';
}

// ---------- your clock data
function getData_() {
  var d = readBig_('DATA');
  if (d) return JSON.parse(d);
  if (!SEED) throw new Error('No starting clock: paste the Code.gs made for you (it has your positions in it).');
  writeBig_('DATA', JSON.stringify(SEED));
  return JSON.parse(JSON.stringify(SEED));
}

// Called by Save in the editor: keeps names, committees and positions' handlers, then updates the doc.
function saveDivisions(divs) {
  var lock = LockService.getScriptLock(); lock.waitLock(20000);
  try {
    var data = getData_();
    if (!divs || divs.length !== data.divisions.length) throw new Error("the positions sent don't match this clock. Reload the page and try again");
    divs.forEach(function (x, i) {
      if (!x || typeof x.name !== 'string' || !Array.isArray(x.handlers)) throw new Error('position ' + (i + 1) + ' is incomplete');
      data.divisions[i].name = x.name; data.divisions[i].committee = x.committee; data.divisions[i].handlers = x.handlers;
    });
    var old = readBig_('DATA'); if (old) writeBig_('PREV', old);
    writeBig_('DATA', JSON.stringify(data));
  } finally { lock.releaseLock(); }
  return { rev: String(Date.now()), data: data, gdoc: syncDoc_() };
}

// Called by Reset in the editor: back to the starting clock (the last version is kept).
function resetData() {
  if (!SEED) throw new Error('there is no starting version in this script to go back to');
  var old = readBig_('DATA'); if (old) writeBig_('PREV', old);
  writeBig_('DATA', JSON.stringify(SEED));
  return { rev: String(Date.now()), data: getData_(), gdoc: syncDoc_() };
}

// If a save went wrong: select "undoLastSave" in the editor and click Run.
function undoLastSave() {
  var p = readBig_('PREV'); if (!p) { Logger.log('Nothing to undo.'); return; }
  writeBig_('DATA', p); syncDoc_(); Logger.log('Back to the version before your last save.');
}

// ---------- the Grok Bots doc
function getSettings() {
  var p = PropertiesService.getScriptProperties();
  var last = p.getProperty('LAST');
  return { shared: p.getProperty('SHARED') || '', time: p.getProperty('TIME') || '7:00 AM', link: docLink_(), last: last ? JSON.parse(last) : null };
}
function saveSettings(o) {
  o = o || {};
  var p = PropertiesService.getScriptProperties();
  p.setProperty('SHARED', String(o.shared || '').slice(0, 4000));
  p.setProperty('TIME', String(o.time || '').trim().slice(0, 60) || '7:00 AM');
  var r = syncDoc_(), s = getSettings(); s.result = r; return s;
}
function docLink_() {
  var id = PropertiesService.getScriptProperties().getProperty('DOC_ID');
  return id ? 'https://docs.google.com/document/d/' + id + '/edit' : '';
}
function openDoc_() {
  var p = PropertiesService.getScriptProperties(), id = p.getProperty('DOC_ID'), doc = null;
  if (id) { try { doc = DocumentApp.openById(id); } catch (x) { doc = null; } }
  if (!doc) { doc = DocumentApp.create(DOC_TITLE); p.setProperty('DOC_ID', doc.getId()); }
  return doc;
}
function now_() { return Utilities.formatDate(new Date(), Session.getScriptTimeZone(), 'MMM d, yyyy h:mm a'); }

function bots_(data) {
  var pos = function (d) { return d.position != null && !d.planned ? d.position : 99; };
  var out = [];
  data.divisions.slice().sort(function (a, b) { return pos(a) - pos(b); }).forEach(function (d) {
    (d.handlers || []).forEach(function (h) {
      if (h.type !== 'ai') return;
      var keys = h.key && h.key.length ? h.key : (h.components || []);
      out.push({ name: h.name, division: d.name, committee: d.committee || '', planned: !!(d.planned || d.position == null),
        role: h.lead || '', account: h.grokAccount || '', instructions: h.instructions || '',
        tasks: (h.components || []).map(function (c) { return { t: c, key: keys.indexOf(c) >= 0 }; }) });
    });
  });
  return out;
}

function syncDoc_() {
  var res;
  try {
    var data = getData_(), p = PropertiesService.getScriptProperties();
    writeDoc_(openDoc_(), { org: data.org || '', ed: data.center && data.center.name || '', updated: now_(),
      shared: p.getProperty('SHARED') || '', bots: bots_(data) });
    res = { ok: true, message: 'Updated.' };
  } catch (e) { res = { ok: false, message: String(e && e.message || e) }; }
  PropertiesService.getScriptProperties().setProperty('LAST', JSON.stringify({ time: now_(), ok: res.ok, message: res.message }));
  return res;
}

function writeDoc_(doc, b) {
  var H = DocumentApp.ParagraphHeading, body = doc.getBody();
  body.clear();
  body.getParagraphs()[0].setText(DOC_TITLE).setHeading(H.TITLE);
  body.appendParagraph('Written automatically by the Daily Cycle app. Last update: ' + b.updated + '. ' +
    'Do not edit here: every Save on the clock replaces this doc. Change bots on the clock instead.');
  body.appendParagraph('For Grok Bots: find the section whose heading is exactly your bot name and follow its standing instructions and tasks. ' +
    'Follow only this doc for your Daily Cycle work, and tell ' + (b.ed || 'the Executive Director') + ' when your section changed since your last check.');
  if (b.shared) {
    body.appendParagraph('Instructions for every bot').setHeading(H.HEADING1);
    String(b.shared).split(/\n+/).forEach(function (l) { if (l.trim()) body.appendParagraph(l); });
  }
  body.appendParagraph('Bots in this doc').setHeading(H.HEADING2);
  b.bots.forEach(function (x) { body.appendListItem(x.name + (x.account ? '  (Grok account: ' + x.account + ')' : '')).setGlyphType(DocumentApp.GlyphType.BULLET); });
  b.bots.forEach(function (x) {
    body.appendParagraph(x.name).setHeading(H.HEADING1);
    var facts = ['Division: ' + x.division + (x.committee ? ' (' + x.committee + ' Committee)' : '') + (x.planned ? ' (planned, not on the clock yet)' : '')];
    if (x.role) facts.push('Role: ' + x.role);
    if (x.account) facts.push('Grok account: ' + x.account);
    facts.forEach(function (f) { body.appendParagraph(f); });
    body.appendParagraph('Standing instructions').setHeading(H.HEADING2);
    if (!String(x.instructions || '').trim()) body.appendParagraph('(None yet. Do your tasks below and send the daily update.)');
    else String(x.instructions).split(/\n/).forEach(function (l) { body.appendParagraph(l); });
    body.appendParagraph('Tasks (★ = key task)').setHeading(H.HEADING2);
    x.tasks.forEach(function (t) { body.appendListItem((t.key ? '★ ' : '') + t.t).setGlyphType(DocumentApp.GlyphType.BULLET); });
  });
  doc.saveAndClose();
}

// Run this once from the editor (select "setup", then Run): it approves access and makes the doc.
function setup() {
  getData_();
  var r = syncDoc_();
  Logger.log(r.ok ? 'Ready. Your Grok Bots doc: ' + docLink_() : 'The doc could not be written: ' + r.message);
}

// ---------- updates (the page only; this script changes only when you paste a new one)
function verOf_(h) { var m = /<meta name="tsdc-page" content="([^;"]+)/.exec(h || ''); return m ? m[1] : '0'; }
function pageVersion_() { return verOf_(pageHtml_()); }
function builtinVersion_() {
  try { return verOf_(HtmlService.createHtmlOutputFromFile('Page').getContent()); } catch (x) { return ''; }
}
function newer_(a, b) {
  var x = String(a).split('.'), y = String(b).split('.');
  for (var i = 0; i < Math.max(x.length, y.length); i++) { var d = (parseInt(x[i], 10) || 0) - (parseInt(y[i], 10) || 0); if (d) return d > 0; }
  return false;
}
function latest_() {
  var r = UrlFetchApp.fetch(UPDATE_URL + '?t=' + Date.now(), { muteHttpExceptions: true });
  if (r.getResponseCode() !== 200) throw new Error('GitHub answered ' + r.getResponseCode());
  return JSON.parse(r.getContentText());
}
function checkUpdate() {
  var cur = pageVersion_(), b = builtinVersion_(), base = { current: cur, builtin: b, updated: !!readBig_('PAGE') && !!b };
  try {
    var v = latest_();
    if (!newer_(v.version, cur)) { base.ok = true; base.available = false; return base; }
    if (v.script > SCRIPT_VERSION) {
      base.ok = false;
      base.message = 'Version ' + v.version + ' needs a new Code.gs: copy it from ' + (v.scriptUrl || 'GitHub') + ', paste it over this one, then Deploy > Manage deployments > Edit > New version.';
      return base;
    }
    base.ok = true; base.available = true; base.latest = v.version; base.notes = v.notes || ''; return base;
  } catch (e) { base.ok = false; base.message = "Couldn't reach GitHub (" + e.message + ')'; return base; }
}
function installUpdate() {
  try {
    var v = latest_();
    if (v.script > SCRIPT_VERSION) return { ok: false, message: 'This update needs a new Code.gs first.' };
    var url = 'https://raw.githubusercontent.com/bertcules/daily-cycle-grok-bots/main/' + String(v.page).replace(/^\/+/, '');
    var r = UrlFetchApp.fetch(url + '?t=' + Date.now(), { muteHttpExceptions: true });
    if (r.getResponseCode() !== 200) return { ok: false, message: 'Download failed (GitHub answered ' + r.getResponseCode() + '). Nothing changed.' };
    var bytes = r.getContent();
    var sha = Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, bytes).map(function (x) { return ('0' + (x & 255).toString(16)).slice(-2); }).join('');
    if (sha !== v.sha256) return { ok: false, message: "The download didn't match its checksum. Nothing changed." };
    var html = Utilities.newBlob(bytes).getDataAsString('UTF-8');
    if (html.indexOf('/*TSDC_DATA*/null') < 0 || html.indexOf('google.script.run') < 0) return { ok: false, message: "The download isn't a Daily Cycle page. Nothing changed." };
    writeBig_('PAGE', html);
    return { ok: true, version: v.version };
  } catch (e) { return { ok: false, message: 'Update not installed (' + e.message + '). Nothing changed.' }; }
}
function useBuiltIn() { writeBig_('PAGE', ''); return true; }
function appUrl() { try { return ScriptApp.getService().getUrl(); } catch (x) { return ''; } }

// ---------- storage: values bigger than one property are split into parts
function readBig_(k) {
  var p = PropertiesService.getScriptProperties(), n = parseInt(p.getProperty(k + '_N') || '0', 10), s = '';
  for (var i = 0; i < n; i++) s += p.getProperty(k + '_' + i) || '';
  return s;
}
function writeBig_(k, s) {
  // A property holds about 9 KB, so parts are at most 3000 characters (3 bytes each at most), never split inside a character pair.
  var p = PropertiesService.getScriptProperties(), old = parseInt(p.getProperty(k + '_N') || '0', 10), parts = {}, n = 0, i = 0;
  while (i < s.length) {
    var e = Math.min(i + 3000, s.length), c = s.charCodeAt(e - 1);
    if (e < s.length && c >= 0xD800 && c <= 0xDBFF) e--;
    parts[k + '_' + (n++)] = s.slice(i, e); i = e;
  }
  parts[k + '_N'] = String(n);
  p.setProperties(parts);
  for (var j = n; j < old; j++) p.deleteProperty(k + '_' + j);
}
