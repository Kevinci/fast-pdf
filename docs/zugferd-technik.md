# ZUGFeRD in fast-pdf — Technik und Nutzung

Stand: fast-pdf 1.2.0. Dieses Dokument richtet sich an Entwickler. Es erklärt,
was `fast-pdf/zugferd` in die PDF-Datei schreibt und wie man damit eine
E-Rechnung erzeugt. Die Einordnung ohne Technik steht in
[`zugferd-einfach.md`](zugferd-einfach.md).

## Kurzfassung

Eine ZUGFeRD-Rechnung (in Frankreich: Factur-X) ist ein PDF/A-3, in dem
dieselbe Rechnung zusätzlich als XML-Datei steckt. Der Mensch liest die Seite,
die Buchhaltungssoftware liest das XML.

fast-pdf baut die **Hülle**: das PDF/A-3, die eingebettete XML-Datei und die
Metadaten, die das Ganze als ZUGFeRD ausweisen. Das **XML selbst** erzeugst du
mit einer anderen Bibliothek und übergibst es.

```ts
import { PDFDocument } from "fast-pdf";
import { facturX } from "fast-pdf/zugferd";

const pdf = new PDFDocument({ font: "inter", metadata: { title: "Rechnung R-2026-0042" } });
pdf.registerFont(interRegular, { family: "inter" });

facturX(pdf, invoiceXml, { profile: "EN 16931" });

pdf.text("Rechnung R-2026-0042", { size: 20 });
await pdf.save("rechnung.pdf");
```

## Nutzung Schritt für Schritt

### 1. Installieren

```sh
npm install fast-pdf
```

`fast-pdf/zugferd` ist ein eigener Einstiegspunkt desselben Pakets. Wer ihn
nicht importiert, bekommt keinen ZUGFeRD-Code ins Bundle. Mit Import kommen
rund 4,3 KB (min+gzip) zum Kern dazu, PDF/A eingeschlossen.

### 2. Eine TrueType-Schrift registrieren

PDF/A verlangt, dass jede Schrift in der Datei eingebettet ist. Die eingebauten
Schriften `helvetica`, `times` und `courier` sind das nicht, und fast-pdf
liefert keine Schriftdatei mit. Du brauchst also eine `.ttf`, für die du eine
Lizenz hast (zum Beispiel Inter oder Noto Sans), und setzt sie als
Standardschrift des Dokuments:

```ts
import { readFileSync } from "node:fs";

const pdf = new PDFDocument({ font: "rechnung", language: "de-DE" });
pdf.registerFont(readFileSync("fonts/Inter-Regular.ttf"), { family: "rechnung" });
pdf.registerFont(readFileSync("fonts/Inter-Bold.ttf"), { family: "rechnung", bold: true });
```

Für jeden Schnitt, den du benutzt (fett, kursiv), muss eine eigene Datei
registriert sein. Für Code-Blöcke in Markdown gibt es
`markdown(source, { codeFont })`.

### 3. Das Rechnungs-XML erzeugen

fast-pdf erzeugt und validiert das XML nicht. Es erwartet eine fertige
**CII-Rechnung** (UN/CEFACT Cross Industry Invoice, Wurzelelement
`CrossIndustryInvoice`). UBL lässt sich in ein ZUGFeRD-PDF nicht einbetten.

Erzeuge das XML mit einer Bibliothek für EN 16931 und prüfe es mit einem
Validator, bevor du es verschickst. Rechtlich maßgeblich sind die
strukturierten Daten, nicht die sichtbare Seite. Beide müssen also dieselben
Werte zeigen; dafür bist du verantwortlich.

### 4. `facturX()` aufrufen

```ts
const handle = facturX(pdf, xml, { profile: "EN 16931" });
```

`xml` ist ein `string` oder ein `Uint8Array`. Der Aufruf kann an beliebiger
Stelle vor `save()` oder `render()` stehen, die Reihenfolge zu den
Zeichenbefehlen spielt keine Rolle.

| Option          | Bedeutung                                                                                           |
| --------------- | --------------------------------------------------------------------------------------------------- |
| `profile`       | **Pflicht.** Das Profil, für das das XML erzeugt wurde (siehe unten).                               |
| `relationship`  | `/AFRelationship` der XML-Datei. Vorgabe: `"Data"` bei MINIMUM und BASIC WL, sonst `"Alternative"`. |
| `description`   | Text in der Anhangsliste des Viewers.                                                               |
| `modDate`       | Änderungsdatum der XML-Datei. Vorgabe: Erstelldatum des Dokuments.                                  |
| `conformance`   | PDF/A-3-Stufe: `"B"` (Vorgabe) oder `"U"`.                                                          |
| `outputProfile` | Ersetzt das mitgelieferte sRGB-Farbprofil durch ein eigenes RGB-Profil.                             |
| `checkXml`      | `false` schaltet die Plausibilitätsprüfung des XML ab.                                              |

### 5. Die sichtbare Rechnung zeichnen und speichern

Danach arbeitest du wie mit jedem fast-pdf-Dokument: `text()`, `table()`,
`image()` und so weiter, dann `save()` oder `render()`.

Weitere Dateien (Stundenzettel, Lieferschein) hängst du über das
zurückgegebene Handle an:

```ts
handle.attach({
  filename: "stundenzettel.csv",
  data: csv,
  mimeType: "text/csv",
  relationship: "Supplement",
});
```

Ein vollständiges, lauffähiges Beispiel steht in
[`examples/zugferd.ts`](../examples/zugferd.ts) (`npm run zugferd`).

## Profile

| `profile`     | Dateiname im PDF | Hinweis                                                     |
| ------------- | ---------------- | ----------------------------------------------------------- |
| `"MINIMUM"`   | `factur-x.xml`   | Ohne Rechnungspositionen. In Deutschland keine E-Rechnung.  |
| `"BASIC WL"`  | `factur-x.xml`   | Ohne Rechnungspositionen. In Deutschland keine E-Rechnung.  |
| `"BASIC"`     | `factur-x.xml`   |                                                             |
| `"EN 16931"`  | `factur-x.xml`   | Der übliche Fall. Nimm dieses, wenn nichts dagegen spricht. |
| `"EXTENDED"`  | `factur-x.xml`   |                                                             |
| `"XRECHNUNG"` | `xrechnung.xml`  |                                                             |

Das Profil muss zum XML passen. fast-pdf liest dafür die Guideline-ID aus dem
XML (`GuidelineSpecifiedDocumentContextParameter/ID`) und vergleicht sie mit
`profile`. Passt beides nicht zusammen, wirft `facturX()` einen Fehler, statt
ein PDF zu schreiben, das in den Metadaten etwas anderes behauptet als im
Inhalt.

## Was technisch in der Datei passiert

`facturX()` macht drei Dinge: Es schaltet das Dokument in den PDF/A-3-Modus,
hängt das XML an und trägt die Factur-X-Metadaten ein. Geschrieben wird alles
erst beim Rendern.

### 1. PDF/A-3-Modus

Der Modus ist derselbe wie bei `pdfA()` aus `fast-pdf/pdfa`. Er ergänzt, was
die Norm ISO 19005-3 verlangt:

- **XMP-Metadaten.** Ein Metadaten-Stream im Katalog (`/Metadata`) mit der
  PDF/A-Kennung `pdfaid:part = 3` und `pdfaid:conformance = B` (oder `U`).
  Titel, Autor und Datum stehen dort gleichlautend zum Info-Dictionary. Der
  Stream ist unkomprimiertes UTF-8, damit Werkzeuge ihn finden, ohne das PDF
  zu parsen.
- **Output-Intent.** Ein Eintrag `/OutputIntents` mit dem Typ `/GTS_PDFA1` und
  einem eingebetteten sRGB-ICC-Profil. Das Profil ist 456 Byte groß und im
  Paket enthalten. Es sagt aus, wie die RGB-Farben des Dokuments gemeint sind.

Und er verweigert beim Rendern alles, was nicht konform sein kann. Der Fehler
ist ein `FastPDFError` mit dem Code `PDFA_VIOLATION` und sagt, was zu ändern
ist:

| Auslöser                                    | Grund                                                     |
| ------------------------------------------- | --------------------------------------------------------- |
| Text in `helvetica`, `times` oder `courier` | Die Schrift ist nicht eingebettet.                        |
| Ein Zeichen, das die Schrift nicht enthält  | PDF/A verbietet Verweise auf das Ersatzzeichen.           |
| Option `encrypt`                            | Archivdateien müssen ohne Schlüssel lesbar bleiben.       |
| `append()` (Seiten aus fremden PDFs)        | Deren Schriften und Farbräume kann fast-pdf nicht prüfen. |
| CMYK-JPEGs                                  | Der Output-Intent des Dokuments ist RGB.                  |
| Formularfelder (`textField()` usw.)         | Ihr Text steht in der nicht eingebetteten Helvetica.      |

Signaturfelder und PAdES-Signaturen bleiben erlaubt.

### 2. Die eingebettete XML-Datei

Das XML wird Byte für Byte so gespeichert, wie du es übergibst:

- **`/EmbeddedFile`-Stream** mit den XML-Bytes. Der MIME-Typ `text/xml` steht
  als `/Subtype`, Größe und Änderungsdatum stehen in `/Params`.
- **`/Filespec`-Dictionary** mit dem Dateinamen in `/F` und `/UF`, der
  Beschreibung in `/Desc` und der Beziehung zum Dokument in
  `/AFRelationship`. `Alternative` heißt: Die Datei ist eine andere
  Darstellung desselben Inhalts.
- **Zwei Verweise im Katalog.** Der Namensbaum `/Names /EmbeddedFiles` macht
  die Datei in der Anhangsliste des Viewers sichtbar. Das Array `/AF`
  (Associated Files) erklärt sie zum zugehörigen Bestandteil des Dokuments;
  dort suchen Validatoren und Rechnungssoftware.

Der Dateiname ist von der Spezifikation festgelegt und deshalb nicht wählbar.

### 3. Die Factur-X-Metadaten

In denselben XMP-Stream schreibt fast-pdf vier Eigenschaften im Namensraum
`urn:factur-x:pdfa:CrossIndustryDocument:invoice:1p0#` (Präfix `fx`):

| Eigenschaft           | Wert                                |
| --------------------- | ----------------------------------- |
| `fx:DocumentFileName` | `factur-x.xml` oder `xrechnung.xml` |
| `fx:DocumentType`     | `INVOICE`                           |
| `fx:Version`          | `1.0`                               |
| `fx:ConformanceLevel` | das Profil, zum Beispiel `EN 16931` |

PDF/A erlaubt eigene XMP-Eigenschaften nur, wenn ein Erweiterungsschema sie
beschreibt. fast-pdf schreibt dieses Schema mit. An diesen vier Werten erkennt
eine Empfängersoftware, dass die Datei ein ZUGFeRD ist und welche Datei sie
auslesen soll.

### Wie das im Code verdrahtet ist

- `src/zugferd/index.ts` enthält `facturX()` und die Plausibilitätsprüfung.
- `src/pdfa/mode.ts` enthält den PDF/A-Modus: Zustand pro Dokument, die
  Verbote und das Schreiben der Katalog-Einträge.
- `src/pdfa/xmp.ts` baut das XMP-Paket, `src/pdfa/icc.ts` liefert das
  sRGB-Profil.
- `src/document/hooks.ts` ist die Naht zum Kern: Der Modus hängt einen
  Render-Hook an das Dokument (`begin`, `image`, `catalog`). Der Kern ruft
  ihn beim Rendern auf, kennt PDF/A aber selbst nicht. Deshalb bleibt ein
  Dokument ohne diesen Import unverändert, und nichts im Haupteinstieg kann
  eine Datei einbetten.

## Was fast-pdf prüft und was nicht

| Wird geprüft                                                    | Wird nicht geprüft                                 |
| --------------------------------------------------------------- | -------------------------------------------------- |
| Das XML hat das Wurzelelement `CrossIndustryInvoice`.           | XML-Schema (XSD)                                   |
| Die Guideline-ID im XML passt zu `profile`.                     | Geschäftsregeln der EN 16931 (Schematron)          |
| Die PDF/A-Verbote aus der Tabelle oben.                         | Ob Beträge im XML und auf der Seite übereinstimmen |
| Dateiname, MIME-Typ und Beziehung der Anhänge sind wohlgeformt. | Inhaltliche Angaben wie die USt-IdNr.              |

Die Prüfung des XML ist eine Plausibilitätsprüfung gegen die zwei häufigsten
Verwechslungen: die falsche Datei und das falsche Profil.

## Das Ergebnis validieren

Zwei Werkzeuge decken zusammen alles ab:

- **veraPDF** prüft, ob die Datei ein gültiges PDF/A-3 ist. Das XML sieht es
  sich nicht an.
- **Mustang** ist die Referenz-Implementierung des ZUGFeRD-Projekts. Es prüft
  die Einbettung, die Metadaten und das XML gegen Schema und Geschäftsregeln.

Beide laufen in der CI von fast-pdf gegen das Beispiel:

```sh
docker run --rm -v "$PWD:/data:ro" verapdf/cli:latest --flavour 3b /data/rechnung.pdf
java -jar Mustang-CLI-2.26.0.jar --action validate --source rechnung.pdf
```

Eine dritte, amtliche Prüfung gibt es nur für das XML: den
[eInvoice Validator der EU-Kommission](https://www.itb.ec.europa.eu/invoice/upload).
Er prüft gegen die Norm EN 16931 und nimmt kein PDF. Zieh das XML vorher
heraus und wähle dort „CII Invoice XML“ (nicht UBL):

```sh
qpdf --show-attachment=factur-x.xml rechnung.pdf > factur-x.xml
```

Die Beispielrechnung, erzeugt mit dem veröffentlichten `fast-pdf@1.2.0`,
besteht alle drei (Stand 30.11.2026):

| Prüfer                            | Geprüft                            | Ergebnis              |
| --------------------------------- | ---------------------------------- | --------------------- |
| veraPDF 1.30.4                    | das PDF als PDF/A-3b (146 Regeln)  | bestanden             |
| Mustang 2.26.0                    | Schema, Schematron, Einbettung     | bestanden             |
| EU-Kommission, eInvoice Validator | das XML als CII, Regelstand 1.3.17 | 0 Fehler, 0 Warnungen |

Nimm mindestens Mustang in deine eigene Pipeline auf. Das PDF von fast-pdf ist
nur so gültig wie das XML, das du hineingibst.

## Häufige Fehler

| Meldung                                              | Ursache und Abhilfe                                                                |
| ---------------------------------------------------- | ---------------------------------------------------------------------------------- |
| `the built-in font "Helvetica" is not embedded`      | Eine TTF registrieren und als `font` des Dokuments setzen.                         |
| `has no glyph for U+…`                               | Die Schrift kennt das Zeichen nicht. Zeichen entfernen oder andere Schrift nehmen. |
| `the XML has no <CrossIndustryInvoice> root element` | Es wurde UBL oder eine andere Datei übergeben. ZUGFeRD braucht CII.                |
| `does not match the profile`                         | `profile` auf das Profil setzen, für das das XML erzeugt wurde.                    |
| `form fields are not supported in PDF/A mode yet`    | Formularfelder aus der Rechnung entfernen.                                         |

## Rechtlicher Rahmen in Deutschland

Ab dem 1. Januar 2027 müssen Unternehmen mit mehr als 800.000 € Vorjahresumsatz
Rechnungen an andere Unternehmen als E-Rechnung ausstellen. ZUGFeRD ab Version
2.0.1 erfüllt das, **außer in den Profilen MINIMUM und BASIC WL**, weil diese
keine Rechnungspositionen enthalten (UStAE 14.1 Abs. 14). Das ist eine
Zusammenfassung und keine Steuerberatung.
