// Script JXA lancé par osascript : quel dossier du Finder se trouve sous le point (x, y) de l'écran ?
// Répond en JSON : { path } pour une fenêtre du Finder ou le Bureau, { other: "Nom de l'app" } si une autre application est dessous.
// Arguments : x y [finder]  — sans « finder », seule la fenêtre survolée est identifiée (aucune demande au Finder).
ObjC.import('CoreGraphics');
function run(argv) {
  var x = Number(argv[0]), y = Number(argv[1]);
  var opts = $.kCGWindowListOptionOnScreenOnly | $.kCGWindowListExcludeDesktopElements;
  var list = ObjC.deepUnwrap(ObjC.castRefToObject($.CGWindowListCopyWindowInfo(opts, 0))) || [];
  var hit = null;
  for (var i = 0; i < list.length; i++) {
    var w = list[i], b = w.kCGWindowBounds;
    if (w.kCGWindowLayer !== 0 || !b || w.kCGWindowAlpha === 0) continue;
    if (b.Width < 40 || b.Height < 40) continue;
    if (x >= b.X && x <= b.X + b.Width && y >= b.Y && y <= b.Y + b.Height) { hit = w; break; }
  }
  if (hit && hit.kCGWindowOwnerName !== 'Finder') return JSON.stringify({ other: hit.kCGWindowOwnerName });
  if (argv[2] !== 'finder') return JSON.stringify({ finder: true, desktop: !hit });
  var F = Application('Finder');
  if (!hit) return JSON.stringify({ path: decodeURI(F.desktop.url()).replace(/^file:\/\//, ''), desktop: true });
  var wins = F.finderWindows();
  for (var j = 0; j < wins.length; j++) {
    var r = wins[j].bounds();
    if (x >= r.x && x <= r.x + r.width && y >= r.y && y <= r.y + r.height) {
      return JSON.stringify({ path: decodeURIComponent(wins[j].target.url()).replace(/^file:\/\//, '') });
    }
  }
  return JSON.stringify({ finder: true, unknown: true });
}
