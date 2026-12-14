# Goodnotes Bomb

Macht aus einem oder mehreren Bildern eine `.goodnotes`-Datei mit so vielen Seiten, wie du willst.

- **Ein Bild:** dasselbe Bild auf jeder Seite.
- **Mehrere Bilder:** die Bilder kommen der Reihe nach und wiederholen sich, bis die Seitenzahl erreicht ist.
- Danach öffnet sich das Teilen-Menü mit `Name.goodnotes`. Wo der Browser das nicht kann, wird die Datei heruntergeladen.

Alles läuft im Browser. Es gibt keinen Server, kein Bild verlässt das Gerät.

## Stand

Das `.goodnotes`-Format ist nicht offiziell dokumentiert. Der Aufbau hier ist aus echten Goodnotes-Exporten
(Schema-Version 24) abgeleitet. Die erzeugten Dateien wurden automatisch Feld für Feld gegen echte Exporte geprüft,
die eingebetteten PDFs sind gültig. **Das Öffnen in der Goodnotes-App selbst wurde beim Bau nicht getestet** und kann
sich mit einem App-Update ändern.

## So ist eine Datei aufgebaut

Eine `.goodnotes`-Datei ist ein ZIP:

| Eintrag | Inhalt |
| --- | --- |
| `index.events.pb` | Operations-Log (Protobuf): Dokument, Anhänge, Papiere, Seiten |
| `attachments/<id>` | einseitiges PDF je Bild, dient als Seitenhintergrund („Papier“) |
| `notes/<id>` | Seiteninhalt, hier leer |
| `index.notes.pb`, `index.attachments.pb`, `index.search.pb` | Verzeichnisse |
| `search/<id>` | leerer Suchindex je PDF |
| `thumbnail.jpg` | Vorschaubild |
| `schema.pb`, `document.info.pb` | Schema-Version, leer |

Jedes Bild wird nur einmal gespeichert. Seiten verweisen auf ihr Papier, deshalb bleibt die Datei auch bei
10.000 Seiten mit demselben Bild klein.

Der Code dazu steht in [`js/goodnotes.js`](js/goodnotes.js).

## Entwickeln

Kein Build-Schritt, nur statische Dateien.

```sh
npm run dev    # http://localhost:5173
npm test       # prüft den Generator
```

Vercel liefert das Repo direkt aus. Jeder Push auf `main` wird veröffentlicht.

## Grenzen

- höchstens 10.000 Seiten und 50 Bilder
- Bilder werden auf 2400 px an der langen Kante verkleinert und als JPEG gespeichert
- Teilen mit Datei braucht einen Browser mit Web Share (Safari auf iPad und iPhone); sonst gibt es den Download

## Quellen und Lizenzen

- Formatwissen: [klappstuhlpy/goodnotes-builder](https://github.com/klappstuhlpy/goodnotes-builder) und
  [Yezun-hikari/handwriting](https://github.com/Yezun-hikari/handwriting)
- [fflate](https://github.com/101arrowz/fflate) (MIT) für die ZIP-Kompression
- Schriften: Unbounded und Instrument Sans (SIL Open Font License), siehe `fonts/`

Inoffizielles Werkzeug. Nicht mit Goodnotes verbunden.
