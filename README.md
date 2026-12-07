# ★ Sternstich

Online-Stichspiel mit Ansagen für 3–6 Spieler im Browser – keine Installation, kein eigener Server.

## Spielregeln (kurz)
- 60 Karten: 4 Farben (♥ ♠ ♣ ♦) mit Werten 1–13, 4 **Magier** (stechen alles) und 4 **Clowns** (verlieren immer).
- Runde 1: 1 Karte pro Spieler, Runde 2: 2 Karten … insgesamt 60 ÷ Spielerzahl Runden.
- **Blindrunde:** In Runde 1 sieht man nur die Karten der anderen, die eigene bleibt verdeckt (abschaltbar).
- Die aufgedeckte Karte bestimmt Trumpf (Magier → Geber wählt, Clown → kein Trumpf).
- Jeder sagt an, wie viele Stiche er macht. Farbe muss bedient werden; Magier und Clown gehen immer.
- Genau getroffen: 20 + 10 pro Stich. **Null-Ansage getroffen: 10 × Rundennummer** (Runde 1: 10, Runde 2: 20 …). Daneben: −10 pro Stich Abweichung.
- Optional: Die Summe der Ansagen darf nicht der Kartenzahl entsprechen.

## So wird gespielt
1. Einer klickt **Raum erstellen** und ist damit Host.
2. Den Link (oder 5-stelligen Code) an die anderen schicken – sie klicken **Beitreten**.
3. Fehlen Leute, kann der Host **Computergegner** hinzufügen.
4. Wichtig: Der Host muss den Tab während des Spiels offen lassen – das Spiel läuft in seinem Browser.
   Mitspieler, die neu laden oder kurz offline sind, kommen automatisch auf ihren Platz zurück.

## Technik
- Reines HTML/CSS/JavaScript, läuft als statische Seite (GitHub Pages).
- Verbindung direkt zwischen den Browsern per WebRTC mit [PeerJS](https://peerjs.com) (nutzt den kostenlosen PeerJS-Vermittlungsserver).
- `engine.js` – Spielregeln, Wertung, Computergegner
- `app.js` – Netzwerk (Host/Client) und Oberfläche

## Auf GitHub Pages veröffentlichen
1. Auf github.com ein neues Repository anlegen (z. B. `sternstich`).
2. Alle Dateien aus diesem Ordner hochladen („Add file → Upload files“) oder per Git:
   ```bash
   git init
   git add .
   git commit -m "Sternstich"
   git branch -M main
   git remote add origin https://github.com/DEIN-NAME/sternstich.git
   git push -u origin main
   ```
3. Im Repository: **Settings → Pages → Source: Deploy from a branch → main / (root)** → Save.
4. Nach ca. 1 Minute ist das Spiel unter `https://DEIN-NAME.github.io/sternstich/` erreichbar.

## Lokal testen
```bash
python3 -m http.server 8000
```
Dann `http://localhost:8000` öffnen (mehrere Tabs = mehrere Spieler).
