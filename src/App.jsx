import React, { useEffect, useMemo, useState } from 'react';
import { Area, AreaChart, CartesianGrid, Legend, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { Activity, AlertTriangle, ArrowDownRight, ArrowUpRight, BrainCircuit, CloudRain, Compass, Gauge, Layers3, MapPin, RefreshCw, ShieldCheck, Wind, Thermometer, ChevronDown } from 'lucide-react';

const MODELS = [
  { id: 'ecmwf_ifs', name: 'ECMWF IFS', type: 'Physics · Europe', color: '#a78bfa' },
  { id: 'ecmwf_aifs025_single', name: 'ECMWF AIFS', type: 'AI · Europe', color: '#38bdf8' },
  { id: 'ncep_gfs_global', name: 'NOAA GFS', type: 'Physics · USA', color: '#34d399' },
  { id: 'icon_global', name: 'DWD ICON', type: 'Physics · Germany', color: '#fbbf24' },
];
const CITIES = [
  { name: 'Chennai', state: 'Tamil Nadu', lat: 13.0827, lon: 80.2707 },
  { name: 'Delhi', state: 'Delhi', lat: 28.6139, lon: 77.2090 },
  { name: 'Mumbai', state: 'Maharashtra', lat: 19.0760, lon: 72.8777 },
  { name: 'Hyderabad', state: 'Telangana', lat: 17.3850, lon: 78.4867 },
  { name: 'Bengaluru', state: 'Karnataka', lat: 12.9716, lon: 77.5946 },
  { name: 'Kolkata', state: 'West Bengal', lat: 22.5726, lon: 88.3639 },
  { name: 'Visakhapatnam', state: 'Andhra Pradesh', lat: 17.6868, lon: 83.2185 },
  { name: 'Jaipur', state: 'Rajasthan', lat: 26.9124, lon: 75.7873 },
];
const round = (v, n=1) => Number.isFinite(v) ? Number(v.toFixed(n)) : null;
const mean = a => a.length ? a.reduce((x,y)=>x+y,0)/a.length : 0;

async function getModel(model, city) {
  const params = new URLSearchParams({ latitude: city.lat, longitude: city.lon, hourly: 'temperature_2m,precipitation,wind_speed_10m', forecast_days: '7', timezone: 'auto', models: model.id });
  const response = await fetch(`https://api.open-meteo.com/v1/forecast?${params}`);
  if (!response.ok) throw new Error(`${model.name} returned HTTP ${response.status}`);
  const json = await response.json();
  const h = json.hourly;
  if (!h?.time?.length) throw new Error(`${model.name} returned no hourly data`);
  return { ...model, hourly: h.time.map((time,i)=>({ time, temperature: h.temperature_2m?.[i] ?? null, rain: h.precipitation?.[i] ?? null, wind: h.wind_speed_10m?.[i] ?? null })) };
}

function getWeights(models, leadHours, regime) {
  // Transparent prototype heuristic. Replace these priors with learned rolling skill scores
  // from forecast-run/observation pairs before claiming validated skill improvement.
  const base = { ecmwf_ifs: 1.00, ecmwf_aifs025_single: 0.96, ncep_gfs_global: 0.91, icon_global: 0.88 };
  const leadPenalty = leadHours > 72 ? { ecmwf_ifs: 1.00, ecmwf_aifs025_single: 1.03, ncep_gfs_global: 0.98, icon_global: 0.90 } : { ecmwf_ifs: 1.02, ecmwf_aifs025_single: 0.96, ncep_gfs_global: 0.94, icon_global: 1.00 };
  const regimeFactor = regime === 'rain' ? { ecmwf_ifs: 1.02, ecmwf_aifs025_single: 1.04, ncep_gfs_global: 1.00, icon_global: 0.94 } : regime === 'wind' ? { ecmwf_ifs: 1.00, ecmwf_aifs025_single: 0.97, ncep_gfs_global: 1.04, icon_global: 1.02 } : { ecmwf_ifs: 1.02, ecmwf_aifs025_single: 1.00, ncep_gfs_global: 0.98, icon_global: 0.96 };
  const raw = models.map(m => base[m.id] * leadPenalty[m.id] * regimeFactor[m.id]);
  const total = raw.reduce((a,b)=>a+b,0) || 1;
  return models.map((m,i)=>({ ...m, weight: raw[i]/total }));
}

export default function App() {
  const [cityName,setCityName] = useState('Chennai');
  const [models,setModels] = useState([]);
  const [loading,setLoading] = useState(false);
  const [error,setError] = useState('');
  const [updated,setUpdated] = useState(null);
  const [metric,setMetric] = useState('temperature');
  const [lead,setLead] = useState('24');
  const [selectedTab,setSelectedTab] = useState('overview');
  const city = CITIES.find(c=>c.name===cityName) || CITIES[0];

  const load = async () => {
    setLoading(true); setError('');
    const results = await Promise.allSettled(MODELS.map(m=>getModel(m,city)));
    const good = results.filter(r=>r.status==='fulfilled').map(r=>r.value);
    const bad = results.filter(r=>r.status==='rejected').map(r=>r.reason.message);
    setModels(good); setUpdated(new Date());
    if (!good.length) setError(`Unable to retrieve model forecasts. ${bad.join(' · ')}`);
    else if (bad.length) setError(`Some models are temporarily unavailable: ${bad.join(' · ')}`);
    setLoading(false);
  };
  useEffect(()=>{ load(); },[cityName]);

  const blended = useMemo(()=>{
    if (!models.length) return [];
    const n = Math.min(...models.map(m=>m.hourly.length));
    return Array.from({length:n},(_,i)=>{
      const rows=models.map(m=>({model:m,point:m.hourly[i]}));
      const rainRegime=mean(rows.map(r=>r.point.rain||0))>=1;
      const windRegime=mean(rows.map(r=>r.point.wind||0))>=30;
      const regime=rainRegime?'rain':windRegime?'wind':'normal';
      const w=getWeights(models,i,regime);
      const weighted=(key)=>{
        const usable=rows.filter(r=>Number.isFinite(r.point[key]));
        const ww=getWeights(usable.map(r=>r.model),i,regime);
        return usable.length ? usable.reduce((s,r,j)=>s+r.point[key]*ww[j].weight,0) : null;
      };
      return { time: rows[0].point.time, temperature:round(weighted('temperature')), rain:round(weighted('rain'),2), wind:round(weighted('wind')), equalTemp:round(mean(rows.map(r=>r.point.temperature).filter(Number.isFinite))), equalRain:round(mean(rows.map(r=>r.point.rain).filter(Number.isFinite)),2), equalWind:round(mean(rows.map(r=>r.point.wind).filter(Number.isFinite))), regime, weights:w };
    });
  },[models]);

  const index = Math.min(Number(lead), blended.length-1);
  const current = blended[Math.max(0,index)] || {};
  const metricKey = metric;
  const metricLabel = metric==='temperature'?'Temperature (°C)':metric==='rain'?'Precipitation (mm)':'Wind speed (km/h)';
  const chartData = blended.filter((_,i)=>i%3===0).map(p=>({ ...p, time:new Date(p.time).toLocaleString('en-IN',{weekday:'short',hour:'2-digit',day:'numeric'}) }));
  const avgWeights = MODELS.map(m=>({ ...m, weight: mean(blended.slice(0,Math.min(72,blended.length)).map(p=>p.weights?.find(w=>w.id===m.id)?.weight ?? 0)) }));
  const available = models.length;
  const maxRain = Math.max(0,...blended.map(p=>p.rain||0));
  const maxWind = Math.max(0,...blended.map(p=>p.wind||0));
  const risk = maxRain>=64.5?'Heavy rainfall signal':maxWind>=50?'High wind signal':blended.some(p=>p.temperature>=40)?'Heat risk signal':'No major threshold crossed';

  return <div className="app-shell">
    <aside className="sidebar">
      <div className="brand"><div className="brand-mark"><Layers3 size={22}/></div><div><b>METAFUSE<span> AI</span></b><small>WEATHER INTELLIGENCE</small></div></div>
      <div className="side-label">WORKSPACE</div>
      {[['overview','◫','Overview'],['models','◈','Model comparison'],['reliability','◎','Reliability weights'],['verification','⌁','Verification lab']].map(([id,ico,label])=><button key={id} className={`nav-item ${selectedTab===id?'active':''}`} onClick={()=>setSelectedTab(id)}><span>{ico}</span>{label}</button>)}
      <div className="side-bottom"><div className="status-dot"></div><div><b>Data connection</b><small>Open-Meteo API</small></div><span className="online">LIVE</span></div>
      <div className="side-foot">SIH26081 · DISASTER MANAGEMENT<br/>Prototype build 1.0.0</div>
    </aside>
    <main className="main">
      <header className="topbar"><div><div className="eyebrow">NATIONAL WEATHER INTELLIGENCE / INDIA</div><h1>Forecast command center</h1></div><div className="top-actions"><div className="live-pill"><i/> LIVE DATA</div><button className="refresh" onClick={load} disabled={loading}><RefreshCw size={15} className={loading?'spin':''}/>{loading?'Updating':'Refresh models'}</button><div className="avatar">MF</div></div></header>
      <section className="location-row"><div className="location-select"><MapPin size={17}/><select value={cityName} onChange={e=>setCityName(e.target.value)}>{CITIES.map(c=><option key={c.name}>{c.name}</option>)}</select><ChevronDown size={14}/><span className="state-name">{city.state}, India</span></div><div className="updated">{updated?`Last updated ${updated.toLocaleTimeString('en-IN',{hour:'2-digit',minute:'2-digit'})}`:'Waiting for data'} · 7-day outlook</div></section>
      {error&&<div className="notice"><AlertTriangle size={16}/>{error}</div>}
      {loading&&!available?<div className="loading"><div className="loader"/>Connecting to forecast models…</div>:<>
      <section className="model-strip"><div className="strip-heading"><span>CONNECTED FORECAST SOURCES</span><span>{available}/{MODELS.length} MODELS RESPONDING</span></div><div className="model-list">{MODELS.map(m=><div className={`model-chip ${models.some(x=>x.id===m.id)?'':'muted'}`} key={m.id}><i style={{background:m.color}}/><div><b>{m.name}</b><small>{m.type}</small></div><span className="chip-status">{models.some(x=>x.id===m.id)?'ACTIVE':'OFFLINE'}</span></div>)}</div></section>
      {selectedTab==='overview'&&<>
        <div className="section-title"><div><div className="eyebrow">ADAPTIVE FORECAST OUTPUT</div><h2>Blended weather outlook</h2></div><div className="lead-select"><label>FORECAST LEAD</label><select value={lead} onChange={e=>setLead(e.target.value)}><option value="0">Now</option><option value="24">+24 hours</option><option value="48">+48 hours</option><option value="72">+72 hours</option><option value="120">+5 days</option></select></div></div>
        <div className="metrics-grid">
          <Metric icon={<Thermometer/>} label="BLENDED TEMPERATURE" value={current.temperature!=null?`${current.temperature}°`:'—'} unit="Celsius" note="Adaptive weighted output" color="purple"/>
          <Metric icon={<CloudRain/>} label="BLENDED PRECIPITATION" value={current.rain!=null?`${current.rain}`:'—'} unit="mm / hour" note={`Peak in outlook: ${round(maxRain,1)} mm/h`} color="blue"/>
          <Metric icon={<Wind/>} label="BLENDED WIND SPEED" value={current.wind!=null?`${current.wind}`:'—'} unit="km/h" note={`Peak in outlook: ${round(maxWind,1)} km/h`} color="green"/>
          <Metric icon={<Gauge/>} label="MODEL CONSENSUS" value={`${available}/${MODELS.length}`} unit="models available" note="Independent forecast sources" color="amber"/>
        </div>
        <section className="panel forecast-panel"><div className="panel-head"><div><h3>Forecast trajectory</h3><p>Multi-model blend compared with individual model outputs</p></div><div className="segmented">{[['temperature','Temperature'],['rain','Rainfall'],['wind','Wind']].map(([v,l])=><button className={metric===v?'chosen':''} onClick={()=>setMetric(v)} key={v}>{l}</button>)}</div></div><div className="chart-legend"><span className="blend-key"/> MetaFuse blend <span className="equal-key"/> Equal-weight baseline</div><div className="chart-wrap"><ResponsiveContainer width="100%" height={290}><LineChart data={chartData} margin={{top:10,right:16,left:0,bottom:4}}><CartesianGrid stroke="#202a3c" strokeDasharray="3 5" vertical={false}/><XAxis dataKey="time" tick={{fill:'#8491a8',fontSize:11}} axisLine={false} tickLine={false} interval={Math.max(0,Math.floor(chartData.length/8))}/><YAxis tick={{fill:'#8491a8',fontSize:11}} axisLine={false} tickLine={false} width={42}/><Tooltip contentStyle={{background:'#10192b',border:'1px solid #29364d',borderRadius:10,color:'#e8eefb'}}/><Line type="monotone" dataKey={metricKey} name="MetaFuse blend" stroke="#a78bfa" strokeWidth={3} dot={false} connectNulls/><Line type="monotone" dataKey={metric==='temperature'?'equalTemp':metric==='rain'?'equalRain':'equalWind'} name="Equal-weight baseline" stroke="#64748b" strokeWidth={2} strokeDasharray="5 5" dot={false} connectNulls/></LineChart></ResponsiveContainer></div><div className="chart-foot"><span>{metricLabel}</span><span>Source: Open-Meteo individual model forecasts</span></div></section>
        <div className="lower-grid"><section className="panel"><div className="panel-head"><div><h3>Adaptive model weights</h3><p>Current blended weighting profile</p></div><span className="tiny-tag">EXPERIMENTAL</span></div><div className="weight-list">{avgWeights.map(m=><div className="weight-row" key={m.id}><div className="weight-name"><i style={{background:m.color}}/><span>{m.name}</span><b>{round(m.weight*100,1)}%</b></div><div className="weight-track"><i style={{width:`${m.weight*100}%`,background:m.color}}/></div></div>)}</div><div className="method-note"><BrainCircuit size={16}/> Prototype uses transparent skill priors and lead-time/weather-regime adjustments. Replace with trained historical error scores for validated operational weights.</div></section>
        <section className="panel risk-panel"><div className="panel-head"><div><h3>Extreme weather watch</h3><p>Threshold screening across the forecast horizon</p></div><AlertTriangle size={18} className="risk-icon"/></div><div className="risk-status"><div className="risk-symbol"><ShieldCheck size={22}/></div><div><b>{risk}</b><small>Automated threshold screening · not an official warning</small></div></div><div className="risk-stats"><div><span>MAX RAINFALL</span><b>{round(maxRain,1)} <small>mm/h</small></b></div><div><span>MAX WIND</span><b>{round(maxWind,1)} <small>km/h</small></b></div></div><p className="disclaimer">Risk thresholds are screening indicators only. Always consult official IMD alerts for safety decisions.</p></section></div>
      </>}
      {selectedTab==='models'&&<section className="panel page-panel"><div className="panel-head"><div><h3>Independent model comparison</h3><p>Forecast values at the selected lead time</p></div></div><div className="table-scroll"><table><thead><tr><th>MODEL</th><th>TEMPERATURE</th><th>RAINFALL</th><th>WIND</th><th>MODEL TYPE</th></tr></thead><tbody>{models.map(m=>{const p=m.hourly[Math.max(0,index)];return <tr key={m.id}><td><i className="table-dot" style={{background:m.color}}/>{m.name}</td><td>{round(p?.temperature)} °C</td><td>{round(p?.rain,2)} mm</td><td>{round(p?.wind)} km/h</td><td>{m.type}</td></tr>})}</tbody></table></div><div className="method-note">Each source is requested independently from the model-specific forecast endpoint. Missing models are excluded from the blend rather than silently imputed.</div></section>}
      {selectedTab==='reliability'&&<section className="panel page-panel"><div className="panel-head"><div><h3>Regional model reliability</h3><p>Current experimental weight profile for {city.name}</p></div></div><div className="empty-state"><BrainCircuit size={34}/><h4>Historical skill learning is the next integration</h4><p>True reliability maps require archived forecast runs matched to observed weather. This prototype displays provisional weights, not measured accuracy. The backend training pipeline will calculate MAE, RMSE and bias by region, lead time, season and weather regime.</p></div></section>}
      {selectedTab==='verification'&&<section className="panel page-panel"><div className="panel-head"><div><h3>Forecast verification lab</h3><p>Compare model predictions against observed weather</p></div></div><div className="empty-state"><Activity size={34}/><h4>Verification dataset required</h4><p>Connect historical forecast runs with station observations or a verified gridded analysis such as ERA5. The evaluation module will report MAE, RMSE, bias and skill against the equal-weight baseline.</p></div></section>}
      <footer className="footer"><span>METAFUSE AI · SIH26081</span><span>Research prototype · Not an official forecast or warning service</span></footer>
      </>}
    </main>
  </div>;
}
function Metric({icon,label,value,unit,note,color}){return <div className="metric-card"><div className={`metric-icon ${color}`}>{icon}</div><div className="metric-label">{label}</div><div className="metric-value">{value}<small>{unit}</small></div><div className="metric-note">{note}</div></div>}
