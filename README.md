# Digitale kerstboom – Kerstontbijt

Online app waarmee ouders per groep kiezen wat hun kind meeneemt naar het
kerstontbijt. Elk kind is een kerstbal in de boom; zodra er een hapje gekozen is,
kleurt de bal.

## Hoe werkt het

| Wie | Wat | Hoe |
|---|---|---|
| **Ouders** | Groep kiezen → op de bal van hun kind tikken → hapje kiezen | Geen account nodig. Link: `https://<site>/` of direct `https://<site>/groep-4` |
| **Leerkracht** | Titel, tekst, namen en hapjes van de eigen groep instellen, keuzes sluiten of wissen | ⚙️ bij de boom + **beheercode** van de groep |
| **Admin (school)** | Groepen aanmaken/verwijderen/sorteren, beheercodes uitdelen, schoolnaam, **koppelingen** | `https://<site>/beheer` + admin-wachtwoord |

- Per hapje stel je in hoe vaak het gekozen mag worden (bijv. croissants 2×, 0 = onbeperkt).
  Is een hapje op, dan zien ouders wie het al heeft gekozen.
- Optioneel mogen ouders zelf iets invullen ("Iets anders…").
- **Koppelingen (webhook) kan alleen een admin instellen.** Leerkrachten en ouders krijgen
  de melding dat dit niet kan; de server weigert het ook.
- De boom ververst elke 20 seconden, zodat ouders elkaars keuzes zien.
- Installeerbaar op telefoon ("Zet op beginscherm").

## Online zetten (Netlify)

1. Netlify → *Add new site* → *Import from Git* → kies deze repository.
2. **Base directory:** `kerstboom` (de rest leest Netlify uit `kerstboom/netlify.toml`).
3. *Site configuration → Environment variables*: zet **`ADMIN_PASSWORD`** op een sterk wachtwoord.
4. Deploy. Ga naar `/beheer`, log in, maak de groepen aan (of klik *Maak groep 1 t/m 8 aan*)
   en geef elke leerkracht een beheercode.

De gegevens worden opgeslagen in **Netlify Blobs** (zit standaard bij Netlify, geen
database nodig). De API draait als Netlify Function op `/api/*`.

## Lokaal draaien

```bash
cd kerstboom
npm install
ADMIN_PASSWORD=geheim npm run dev   # http://localhost:8888
```

Lokaal worden de gegevens bewaard in `kerstboom/.data/store.json`.

## Opbouw

```
kerstboom/
├─ public/              # frontend (HTML/CSS/JS, geen build)
├─ lib/core.mjs         # API-logica, rollen en validatie
├─ netlify/functions/   # Netlify Function → Netlify Blobs
├─ dev-server.mjs       # lokale server met bestandsopslag
└─ netlify.toml
```
