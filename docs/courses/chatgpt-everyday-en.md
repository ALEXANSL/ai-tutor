# ChatGPT for everyday life: the English version (D-234)

The English version is a separate course with the same 18 modules, in the same order, with the same goals.
It is not a translation. Every local example is replaced with one an English-speaking viewer knows.
The general rules are in `app/prompts/studio_adult.md` and `app/prompts/deck_course.md` (section `english`), and in `ENGLISH_LOCALIZATION` (`app/src/server/studio/language-versions.ts`).

## What changes (found in the Ukrainian modules on 2026-12-19)

| Module | Ukrainian example | English version |
|---|---|---|
| 1, 3, 5, 12, 13, 16, 17 | amounts in UAH (gift up to 1000 UAH, budget 8000 UAH, a call asking for 10 000 UAH) | US dollars with realistic amounts (gift up to $40, a weekend budget of $1,200, a call asking for $2,000) |
| 2 | "Tell me about Lviv" → a 2-day route around Lviv; a family of four arriving by train | a weekend in Rome; a family of four arriving by train at Roma Termini |
| 6 | a Saturday in Lviv for a family with children 9 and 13 | a Saturday in London |
| 18 | a trip to the Carpathians | a hike in the Swiss Alps |
| 3 | current prices in Ukraine, with links | current prices in your country, with links |
| 4 | Diia; gas emergency 104 | a government app; "your local emergency number" or the gas company |
| 7 | a letter to the housing office (ЖЕК) about the lift | a letter to the building management or landlord |
| 7 | an English letter explained in simple Ukrainian | a letter in Spanish explained in plain English |
| 8 | 10 phrases in Albanian with pronunciation in Ukrainian letters; visa check on the Ukrainian Foreign Ministry site | 10 phrases in Italian with simple English pronunciation; your government's official travel advice |
| 12, 13 | passport and РНОКПП; IBAN UA21… | passport and tax ID number; a made-up example IBAN |
| 5, 11, 15, 18 | "answer in Ukrainian", a card text in Ukrainian, practise English and get corrections in Ukrainian | in English; practise Spanish with corrections in English |

## Screenshots and voice

- The Ukrainian screenshots are not copied to the English version. English screenshots will be taken later from the project ChatGPT account.
- The English version gets an English voice (en-GB by default), not the Ukrainian "UA Man" voice. The course voice can be changed under «Голос курсу».
- The English version stops after its plan, like the Ukrainian one: Alex checks the plan and adds screenshots, then approves.

## Cost (estimate, 2026-12-19)

- Model calls: about $5 per module, about $90 for 18 modules.
- ElevenLabs voice: the Ukrainian course used about 260k characters. On 2026-12-19, 179k of 516k characters were left until about 2026-12-27. Beyond that, the voice switches to OpenAI, so the course would have two voices. Recommended: voice the modules after the ElevenLabs reset, or top up first.
