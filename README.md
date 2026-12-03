# Digitale kerstboom – Kerstontbijt

Online app waarmee ouders per groep kiezen wat hun kind meeneemt naar het
kerstontbijt. Elk kind is een kerstbal in de boom; zodra er een hapje gekozen is,
kleurt de bal.

## Hoe werkt het

| Wie | Wat | Waar |
|---|---|---|
| **Ouders** | Groep kiezen → op de bal van hun kind tikken → activiteit kiezen | `https://<site>/` (openbare startpagina) of de deelbare groepslink `https://<site>/groep-4` |
| **Beheerder van een groep** (leerkracht of klassenouder) | Alles van die groep: namen, activiteiten, aantallen, alle teksten, keuzes sluiten/wissen/corrigeren, eigen beheercode wijzigen | `https://<site>/groep-4/beheer` (of ⚙️ bij de boom) + beheercode van de groep |
| **Admin (school)** | Groepen aanmaken/verwijderen/sorteren, beheercodes uitdelen, teksten van de startpagina, elke groep inrichten | `https://<site>/beheer` + admin-wachtwoord |

- **Niet overschrijven:** is er voor een kind gekozen, dan kan alleen het toestel waarmee
  gekozen is de keuze nog wijzigen. Andere ouders zien "al gekozen" en worden naar de
  beheerder van de groep verwezen. De groepsbeheerder kan elke keuze wissen of aanpassen.
- **Alles instelbaar per groep:** titel, tekst voor ouders, het woord voor een activiteit
  (bijv. hapje/gerecht/taak), de keuzevraag, de kop boven de lijst, de knop en voorbeeldtekst
  voor zelf invullen en de melding na kiezen. `{naam}` wordt de naam van het kind.
- **Hoe kiezen ouders?** Per groep in te stellen:
  - *Vrij invullen* (standaard): ouders typen zelf wat ze maken of meenemen.
  - *Vaste lijst*: ouders kiezen uit activiteiten die de beheerder klaarzet; per activiteit
    stel je in hoe vaak die gekozen mag worden (0 = onbeperkt).
  - *Combinatie*: kiezen uit de lijst óf zelf iets invullen.
- **Toegangswachtwoord per groep (optioneel):** de groepsbeheerder of admin kan de boom van een groep
  afschermen. Ouders vullen het wachtwoord eenmalig in; het toestel onthoudt het 60 dagen. Na wijzigen
  van het wachtwoord moeten ouders het nieuwe invullen. Beheerders hebben altijd toegang.
- **Groepsnamen zijn vrij** (bijv. *Groep 4/5* of *Groep 1/2b*). Hernoemen kan in het schoolbeheer
  (✏️ Naam) en in het groepsbeheer; de link van de groep blijft daarbij hetzelfde.
- **Grote (combi)groepen blijven leesbaar op de telefoon:** de boom past het aantal ballen per rij
  aan de schermbreedte aan (4 op een telefoon, meer op tablet/laptop), lange namen worden kleiner
  gezet en vanaf 13 kinderen staat er een zoekveld boven de boom om je kind snel te vinden.
- De boom ververst elke 20 seconden en is installeerbaar op de telefoon ("Zet op beginscherm").

## Online zetten (Netlify)

1. Netlify → *Add new site* → *Import from Git* → kies deze repository.
2. Laat *Base directory* leeg; de instellingen staan in `netlify.toml`.
3. *Site configuration → Environment variables*: zet **`ADMIN_PASSWORD`** op een sterk wachtwoord.
4. Deploy. Ga naar `/beheer`, log in, maak de groepen aan (of klik *Maak groep 1 t/m 8 aan*)
   en geef elke groepsbeheerder de beheercode en de link `/<groep>/beheer`.

De gegevens worden opgeslagen in **Netlify Blobs** (zit standaard bij Netlify, geen
database nodig). De API draait als Netlify Function op `/api/*`.

## Lokaal draaien

```bash
npm install
ADMIN_PASSWORD=geheim npm run dev   # http://localhost:8888
```

Lokaal worden de gegevens bewaard in `.data/store.json`.

## Opbouw

```
.
├─ public/              # frontend (HTML/CSS/JS, geen build)
├─ lib/core.mjs         # API-logica, rollen en validatie
├─ netlify/functions/   # Netlify Function → Netlify Blobs
├─ dev-server.mjs       # lokale server met bestandsopslag
└─ netlify.toml
```
