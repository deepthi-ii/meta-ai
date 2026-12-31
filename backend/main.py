"""MetaFuse AI model-skill service.

POST /train accepts rows with model, region, season, lead_hours, regime,
observed and predicted. It learns error-based reliability weights using
rolling groups. Do not use synthetic rows as evidence of forecast skill.
"""
from collections import defaultdict
from typing import Literal
import numpy as np
from fastapi import FastAPI, HTTPException
from pydantic import BaseModel, Field

app = FastAPI(title="MetaFuse AI Skill Engine", version="1.0.0")

class VerificationRow(BaseModel):
    model: str
    region: str
    season: str
    lead_hours: int = Field(ge=0)
    regime: Literal["normal", "rain", "heat", "wind"]
    variable: Literal["temperature", "rain", "wind"]
    observed: float
    predicted: float

class TrainRequest(BaseModel):
    rows: list[VerificationRow]
    region: str | None = None
    season: str | None = None
    lead_bucket: str = "all"  # all, 0-24, 24-72, 72+
    regime: str | None = None
    variable: str = "temperature"

class WeightRequest(BaseModel):
    model_errors: dict[str, float]
    temperature: float = 0.0
    precipitation: float = 0.0
    wind_speed: float = 0.0

@app.get("/")
def health():
    return {"service": "MetaFuse AI Skill Engine", "status": "ok", "note": "Provide verified forecast-observation pairs to train model weights."}

def bucket(hours: int) -> str:
    if hours <= 24: return "0-24"
    if hours <= 72: return "24-72"
    return "72+"

@app.post("/train")
def train(req: TrainRequest):
    rows = [r for r in req.rows if r.variable == req.variable
            and (req.region is None or r.region == req.region)
            and (req.season is None or r.season == req.season)
            and (req.regime is None or r.regime == req.regime)
            and (req.lead_bucket == "all" or bucket(r.lead_hours) == req.lead_bucket)]
    if len(rows) < 8:
        raise HTTPException(400, "At least 8 matching verified samples are required for a provisional skill estimate.")
    errors = defaultdict(list)
    biases = defaultdict(list)
    for r in rows:
        err = r.predicted - r.observed
        errors[r.model].append(abs(err))
        biases[r.model].append(err)
    mae = {m: float(np.mean(v)) for m,v in errors.items()}
    # Inverse-MAE skill weights; epsilon prevents division by zero.
    inv = {m: 1.0 / max(v, 1e-6) for m,v in mae.items()}
    total = sum(inv.values())
    weights = {m: v/total for m,v in inv.items()}
    return {"sample_count": len(rows), "variable": req.variable,
            "filters": {"region": req.region, "season": req.season, "lead_bucket": req.lead_bucket, "regime": req.regime},
            "mae": mae, "bias": {m: float(np.mean(v)) for m,v in biases.items()},
            "weights": weights, "method": "inverse-MAE skill weighting",
            "warning": "Weights are only as representative as the supplied verified samples."}

@app.post("/blend")
def blend(req: WeightRequest):
    if not req.model_errors:
        raise HTTPException(400, "model_errors cannot be empty")
    if any(v < 0 for v in req.model_errors.values()):
        raise HTTPException(400, "Errors must be non-negative")
    inv = {m: 1.0/max(e,1e-6) for m,e in req.model_errors.items()}
    total = sum(inv.values())
    weights = {m: v/total for m,v in inv.items()}
    return {"weights": weights, "method": "inverse-MAE", "models": len(weights)}
