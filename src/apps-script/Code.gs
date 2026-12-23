/**
 * BotForm answers -> this Google Sheet.
 * Made at https://botform.app for: __FORM__
 *
 * Runs in your account, on your Sheet. Answers come here straight from the browser of the person who gave them.
 * It takes BotForm's webhook format, described at https://botform.app/guides/webhook/
 * After any change here: Deploy > Manage deployments > Edit > new version > Deploy. The address stays the same.
 *
 * @OnlyCurrentDoc
 */

var TAB = 'Answers';
var MAX_COLUMNS = 100;
var MAX_CELL = 5000;
var MAX_BODY = 200000;

function doPost(e) {
  try {
    var body = (e && e.postData && e.postData.contents) || '';
    if (!body || body.length > MAX_BODY) return reply({ ok: false, error: 'empty or too long' });
    var data = JSON.parse(body);
    // People never see this field. Bots that fill in everything do, so their rows are quietly dropped.
    if (data.trap) return reply({ ok: true });
    if (!data.answers || typeof data.answers !== 'object') return reply({ ok: false, error: 'no answers' });
    var saved = save(data);
    // <notify>
    if (saved) notify(data);
    // </notify>
    return reply({ ok: true, repeat: !saved });
  } catch (error) {
    return reply({ ok: false, error: String(error && error.message || error) });
  }
}

/** Opening the web app address in a browser shows this, which means it is live. */
function doGet() {
  return reply({ ok: true, botform: 1 });
}

/** Adds one row. Returns false when this exact submission was already saved, which happens after a retry. */
function save(data) {
  var lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    var cache = CacheService.getScriptCache();
    var id = 'bf-' + String(data.id || '').slice(0, 80);
    if (data.id && cache.get(id)) return false;

    var sheet = answersTab();
    var width = sheet.getLastColumn();
    var header = width ? sheet.getRange(1, 1, 1, width).getValues()[0].map(String) : [];
    var known = header.length;
    if (!known) header.push('Received');
    // The form sends its full list of questions, so the first row already lines up with them. Older links call it columns.
    var asked = Array.isArray(data.questions) ? data.questions.map(function (q) { return q && q.key; }) : data.columns;
    (Array.isArray(asked) ? asked : []).concat(Object.keys(data.answers)).forEach(function (name) {
      name = String(name == null ? '' : name).slice(0, 80);
      if (name && header.indexOf(name) === -1 && header.length < MAX_COLUMNS) header.push(name);
    });
    // Better to refuse, so the person can copy their answers, than to save a row with some of them missing.
    if (Object.keys(data.answers).some(function (name) { return name && header.indexOf(name.slice(0, 80)) === -1; })) {
      throw new Error('This Sheet has no room for more columns');
    }
    if (header.length > known) {
      sheet.getRange(1, known + 1, 1, header.length - known).setValues([header.slice(known).map(function (name) { return cell(name, true); })]).setFontWeight('bold');
    }
    if (!known) sheet.setFrozenRows(1);

    var answers = Object.create(null);
    Object.keys(data.answers).forEach(function (name) { answers[String(name).slice(0, 80)] = data.answers[name]; });
    var row = header.map(function (name) {
      if (name in answers) return cell(answers[name]);
      return name === 'Received' ? new Date() : '';
    });
    sheet.getRange(sheet.getLastRow() + 1, 1, 1, row.length).setValues([row]);
    SpreadsheetApp.flush();
    if (data.id) cache.put(id, '1', 21600);
    return true;
  } finally {
    lock.releaseLock();
  }
}

/** The "Answers" tab. An untouched first tab is renamed; otherwise a new one is added and nothing else is changed. */
function answersTab() {
  var book = SpreadsheetApp.getActiveSpreadsheet();
  var tab = book.getSheetByName(TAB);
  if (tab) return tab;
  var first = book.getSheets()[0];
  return first && first.getLastRow() === 0 ? first.setName(TAB) : book.insertSheet(TAB);
}

/** Text that Sheets would run as a formula, or reshape into a number, a date ("Dec 24") or a TRUE, is stored as plain text. */
function cell(value, isName) {
  if (typeof value === 'number' || typeof value === 'boolean') return value;
  var text = (Array.isArray(value) ? value.join(', ') : String(value == null ? '' : value)).slice(0, MAX_CELL);
  // A date is an answer worth having as a date. As a column's name it would no longer match itself.
  if (!isName && /^\d{4}-\d{2}-\d{2}$/.test(text)) return text;
  var risky = /^[\s=+\-@'\d.,$€£¥₹]/.test(text) || /^(true|false)$/i.test(text) || (text.length < 40 && /\d/.test(text));
  return risky ? "'" + text : text;
}

// <notify>
/** One short email to you per answer. Google limits how many a day; the row is saved either way. */
function notify(data) {
  try {
    var lines = Object.keys(data.answers).map(function (name) {
      var value = data.answers[name];
      return name + ': ' + (Array.isArray(value) ? value.join(', ') : value);
    });
    MailApp.sendEmail(
      Session.getEffectiveUser().getEmail(),
      'New answer: ' + __TITLE__,
      lines.join('\n').slice(0, 20000) + '\n\n' + SpreadsheetApp.getActiveSpreadsheet().getUrl()
    );
  } catch (error) {
    console.warn('Email not sent: ' + error);
  }
}
// </notify>

function reply(result) {
  return ContentService.createTextOutput(JSON.stringify(result)).setMimeType(ContentService.MimeType.JSON);
}
