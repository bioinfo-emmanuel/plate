// PLATE → Google Sheets. Paste into Extensions → Apps Script of a new Google Sheet,
// then Deploy → New deployment → Web app → Execute as: Me, Who has access: Anyone. Copy the web app URL into PLATE.
function doPost(e) {
  var data = JSON.parse(e.postData.contents);
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  Object.keys(data.tables).forEach(function (name) {
    var rows = data.tables[name];
    var sh = ss.getSheetByName(name) || ss.insertSheet(name);
    sh.clearContents();
    if (rows.length) sh.getRange(1, 1, rows.length, rows[0].length).setValues(rows);
    sh.setFrozenRows(1);
  });
  var log = ss.getSheetByName('Sync log') || ss.insertSheet('Sync log');
  log.appendRow([new Date(), data.term, data.sentAt]);
  return ContentService.createTextOutput('ok');
}
