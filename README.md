# Sensommarnatt / POTATISKÖRD

Next.js 15 + Supabase.

## Kom igång
1. `cp .env.example .env.local` och fyll i `NEXT_PUBLIC_SUPABASE_URL` + `NEXT_PUBLIC_SUPABASE_ANON_KEY`.
2. Kör `supabase/schema.sql` i Supabase SQL Editor (rör inte befintliga tabeller, allt är `if not exists`).
3. Kör `supabase/seed_app_data.sql` en gång (fyller de nya tabellerna med den data som tidigare var hårdkodad; säker att köra om).
4. `npm install` och `npm run dev`. Kontrollera typer med `npm run typecheck`.

## Hur datat flödar
Varje sida är en server component (`page.tsx`) som hämtar från Supabase och skickar data som props till en klientkomponent
(`*Client.tsx`). Därför renderas sidan komplett direkt, utan att innehåll byter plats efter laddning.
Hämtningen ligger i `src/lib/data.ts`; typer i `src/lib/types.ts`.

| Sida | Tabell(er) |
|---|---|
| Översikt | potatiskord_project, _clusters, _persons, _todos, _activity |
| DNA-kluster | potatiskord_cluster_state, potatiskord_project |
| Personakter | potatiskord_personakter |
| Träd | potatiskord_scenarios |
| Karta | potatiskord_map_stories, potatiskord_places |

## Känt kvar
- Inget inloggningsskydd på sidorna ännu. Efter det: stäng RLS-policyerna i `schema.sql` till `authenticated`.
- Mörkt tema: knappen sätter `data-theme="dark"` men CSS saknar mörka färger.
- `/sources` är en platshållare.
