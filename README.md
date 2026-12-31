# MetaFuse AI — SIH26081

Adaptive multi-model weather forecast blending prototype.

## Included
- React/Vite dashboard with live, independent model pulls from Open-Meteo.
- ECMWF IFS, ECMWF AIFS, NOAA GFS and DWD ICON model selection.
- Transparent experimental lead-time/weather-regime weight heuristic.
- Adaptive blend vs equal-weight chart, model comparison and risk screening.
- FastAPI skill service that calculates MAE, bias and inverse-MAE weights from verified forecast/observation pairs.

## Run the dashboard (Windows Command Prompt)
1. Install Node.js LTS if it is not installed.
2. Open Command Prompt.
3. Run:

```cmd
cd %USERPROFILE%\Downloads
```

Copy this project folder into Downloads, then:

```cmd
cd metafuse-ai
npm.cmd install
npm.cmd run dev
```

Open the local URL printed by Vite (usually http://localhost:5173).

## Run the ML skill API
Open a second Command Prompt:

```cmd
cd metafuse-ai\backend
py -m venv .venv
.venv\Scripts\activate
pip install -r requirements.txt
uvicorn main:app --reload
```

API docs: http://127.0.0.1:8000/docs

## Data and scientific validity
The live dashboard currently fetches independent model forecasts through Open-Meteo. The initial browser blend uses explicitly labelled experimental skill priors and modest lead/regime adjustments. It is **not yet a trained or verified AI model** and the UI does not claim otherwise.

For a defensible SIH evaluation, build a verification dataset from archived individual forecast runs matched to observations. Open-Meteo's Single Runs API documents archived forecast runs; ECMWF IFS has a longer archive, while other models are available from April 2026 onward. IMD provides official forecast/warning API documentation. NCMRWF IMDAA historical reanalysis is another possible research dataset, subject to access and usage terms.

Then send verified records to `POST /train`. Required row fields: `model`, `region`, `season`, `lead_hours`, `regime`, `variable`, `observed`, `predicted`. Never mix forecast values with reanalysis/observations without matching timestamps, units, grid/station and valid times.

## Deploy
- Frontend: push this folder to GitHub and import it into Vercel. Framework preset: Vite; build command `npm run build`; output directory `dist`.
- FastAPI: deploy `backend/main.py` and `backend/requirements.txt` to a Python host (Render/Railway/Fly.io). Configure CORS and a frontend environment variable before connecting it.
- Supabase can be added for storing verified forecast runs, observation records, training metadata and user settings.

## Important limitations
- This is a research/hackathon prototype, not an official warning service.
- Open-Meteo is an aggregator/API, not direct NCMRWF operational data.
- The dashboard's current weights are transparent experimental priors. Do not present them as measured historical skill.
- Extreme-weather thresholds are screening indicators, not IMD alert categories.
