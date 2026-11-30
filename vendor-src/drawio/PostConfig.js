/*
 * Tinta's draw.io PostConfig (scripts/drawio.mjs copies it over draw.io's js/PostConfig.js; it
 * runs after app.min.js): no icon search service (it would ask a server).
 */
window.ICONSEARCH_PATH = null;
window.ICON_SERVICE_PATH = null;

// Files say they were last saved by Tinta (draw.io writes its page's host name: "editor" here),
// as draw.io's own apps write theirs ("Electron", "app.diagrams.net"). Left alone if draw.io changes.
(function () {
  if (typeof EditorUi === 'undefined' || typeof EditorUi.prototype.createFileData !== 'function') return;
  var create = EditorUi.prototype.createFileData;
  EditorUi.prototype.createFileData = function () {
    var data = create.apply(this, arguments);
    return typeof data === 'string' && data.substring(0, 13) === '<mxfile host=' ? data.replace(/^<mxfile host="[^"]*"/, '<mxfile host="Tinta"') : data;
  };
})();
