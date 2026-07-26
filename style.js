```javascript
/* ============================================================
   MUST SMART FARM DASHBOARD  —  script.js (Firebase Native)
   Matches ESP32 JSON Payload 1-to-1 & Retains All Custom Engines
   + Rule-Based Intelligence Engine Advisory System
   ============================================================ */

// ── CONFIGURATION & CENTRAL SYSTEM STATE ──
var CFG = {
  databaseURL: "https://must-intelligent-farm-4f9fa-default-rtdb.firebaseio.com/",
  maxPoints:   40                     
};

var S = {
  connected: false,
  pump: false, 
  valve: false,
  sysMode: 'AUTO',
  tempMin: 999, tempMax: -999,
  humMin:  999, humMax:  -999,
  tempHist:  [], humHist:  [],
  soilHist:  [], threshHist: [],
  timeLabels: [],
  lastThresh: 65
};

// Initialize Firebase Production Instance
firebase.initializeApp({ databaseURL: CFG.databaseURL });
var database = firebase.database();

// ── REALTIME HEADER CLOCK ENGINE ──
function tick() {
  var el = document.getElementById('clock');
  if (el) el.textContent = new Date().toLocaleTimeString('en-US', {hour12:false});
}
tick(); setInterval(tick, 1000);

// ── INSTRUMENTATION GAUGE RENDER ENGINE ──
var ARC = 188;
function gOffset(pct) { return ARC - (Math.min(Math.max(pct,0),100)/100)*ARC; }

function setGauge(arcId, valId, value, min, max, decimals) {
  var pct = ((value - min) / (max - min)) * 100;
  var arc = document.getElementById(arcId);
  var val = document.getElementById(valId);
  if (arc) arc.style.strokeDashoffset = gOffset(pct);
  if (val) val.textContent = (decimals != null) ? (+value).toFixed(decimals) : value;
}

function drawTicks(gId, cx, cy, r, count) {
  var g = document.getElementById(gId); if (!g) return;
  for (var i = 0; i <= count; i++) {
    var a = (180 + (i/count)*180) * Math.PI/180;
    var isMaj = (i%2===0);
    var l = document.createElementNS('http://www.w3.org/2000/svg','line');
    l.setAttribute('x1', cx+(r+4)*Math.cos(a));   l.setAttribute('y1', cy+(r+4)*Math.sin(a));
    l.setAttribute('x2', cx+(isMaj?r-10:r-6)*Math.cos(a)); l.setAttribute('y2', cy+(isMaj?r-10:r-6)*Math.sin(a));
    l.setAttribute('stroke', isMaj?'#cbd5e1':'#eaedf2'); // Matches modern clean visibility rules
    l.setAttribute('stroke-width', isMaj?'1.5':'1');
    g.appendChild(l);
  }
}

function setNeedle(id, pct, cx, cy, r) {
  var a = (180 + (Math.min(Math.max(pct,0),100)/100)*180) * Math.PI/180;
  var el = document.getElementById(id); if (!el) return;
  el.setAttribute('x1', cx+(r-14)*Math.cos(a)); el.setAttribute('y1', cy+(r-14)*Math.sin(a));
  el.setAttribute('x2', cx+(r+8) *Math.cos(a)); el.setAttribute('y2', cy+(r+8) *Math.sin(a));
}

// Global Initialization of SVG Instrument Ticks
['ticks-temp','ticks-hum','ticks-tank','ticks-soil','ticks-wlvl','ticks-pid','ticks-et'].forEach(function(id) {
  drawTicks(id, 75, 85, 60, 10);
});

setNeedle('tank-low-needle', 20, 75, 85, 60);
setNeedle('pid-thresh', 30, 75, 85, 60);

// ── CUSTOM CANVAS ANALYTICS CHART ENGINE ──
var chartFns = {};
function initChart(id, datasets, opts) {
  var canvas = document.getElementById(id); if (!canvas) return;
  var dpr = window.devicePixelRatio || 1;

  function render() {
    var W = canvas.clientWidth, H = canvas.clientHeight;
    canvas.width = W*dpr; canvas.height = H*dpr;
    var ctx = canvas.getContext('2d'); ctx.scale(dpr, dpr);
    var pad = {t:8,r:8,b:18,l:28};
    var cw = W-pad.l-pad.r, ch = H-pad.t-pad.b;
    var min = opts.min, max = opts.max;
    var n = datasets[0].data.length; if (n < 2) return;

    // Grid Mapping (Optimized for light-surface modern cards)
    ctx.strokeStyle='rgba(203, 213, 225, 0.4)'; ctx.lineWidth=1;
    for (var i=0; i<=4; i++){
      var y=pad.t+(i/4)*ch;
      ctx.beginPath(); ctx.moveTo(pad.l,y); ctx.lineTo(pad.l+cw,y); ctx.stroke();
      ctx.fillStyle='#64748b'; ctx.font='9px Orbitron,monospace'; ctx.textAlign='right';
      ctx.fillText(Math.round(max-(i/4)*(max-min)), pad.l-3, y+3);
    }

    // Horizontal Timestamp Labels Axis
    if (opts.labels && opts.labels.length===n) {
      ctx.fillStyle='#64748b'; ctx.font='7px Exo 2,sans-serif'; ctx.textAlign='center';
      var step=Math.max(1,Math.floor(n/6));
      for (var j=0; j<n; j+=step)
        ctx.fillText(opts.labels[j], pad.l+(j/(n-1))*cw, H-pad.b+11);
    }

    // Dynamic Upper/Lower Threshold Tracing Lines
    if (opts.threshData && opts.threshData.length===n) {
      for (var k=0; k<n-1; k++){
        var ty1=pad.t+((max-opts.threshData[k])/(max-min))*ch;
        var ty2=pad.t+((max-opts.threshData[k+1])/(max-min))*ch;
        var tx1=pad.l+(k/(n-1))*cw, tx2=pad.l+((k+1)/(n-1))*cw;
        ctx.strokeStyle='rgba(245,158,11,.6)'; ctx.setLineDash([4,4]); ctx.lineWidth=1.2;
        ctx.beginPath(); ctx.moveTo(tx1,ty1); ctx.lineTo(tx2,ty2); ctx.stroke();
      }
      ctx.setLineDash([]);
    }

    // Dynamic Dataset Curve Rendering
    datasets.forEach(function(ds){
      var pts=ds.data.map(function(v,i){
        return {x:pad.l+(i/(n-1))*cw, y:pad.t+((max-v)/(max-min))*ch};
      });
      var g2=ctx.createLinearGradient(0,pad.t,0,pad.t+ch);
      g2.addColorStop(0,ds.color+'30'); g2.addColorStop(1,ds.color+'00');
      ctx.beginPath(); ctx.moveTo(pts[0].x,pad.t+ch);
      pts.forEach(function(p){ctx.lineTo(p.x,p.y);});
      ctx.lineTo(pts[n-1].x,pad.t+ch); ctx.closePath();
      ctx.fillStyle=g2; ctx.fill();
      ctx.beginPath();
      pts.forEach(function(p,i){if(i===0)ctx.moveTo(p.x,p.y);else ctx.lineTo(p.x,p.y);});
      ctx.strokeStyle=ds.color; ctx.lineWidth=2; ctx.lineJoin='round';
      ctx.stroke();
      ctx.fillStyle=ds.color;
      pts.forEach(function(p){ctx.beginPath();ctx.arc(p.x,p.y,2,0,Math.PI*2);ctx.fill();});
    });
  }

  chartFns[id]=render; render();
  window.addEventListener('resize',render);
}

// Instantiate Diagnostic Visual Curves
initChart('c-temp',[{data:S.tempHist, color:'#f97316'},{data:S.humHist, color:'#0077cc'}],{min:0,max:100,labels:S.timeLabels});
initChart('c-soil',[{data:S.soilHist, color:'#10b981'}],{min:0,max:100,labels:S.timeLabels,threshData:S.threshHist});

function redrawCharts(){Object.keys(chartFns).forEach(function(id){chartFns[id]();});}

function pushPoint(temp,hum,soil,thresh){
  var lbl=new Date().toLocaleTimeString('en-US',{hour12:false,hour:'2-digit',minute:'2-digit'});
  S.tempHist.push(temp);  S.humHist.push(hum); S.soilHist.push(soil); S.threshHist.push(thresh); S.timeLabels.push(lbl);
  if(S.tempHist.length>CFG.maxPoints){
    S.tempHist.shift(); S.humHist.shift(); S.soilHist.shift(); S.threshHist.shift(); S.timeLabels.shift();
  }
  redrawCharts();
}

// ── LIVE CLOUD SENSOR INGESTION & INFRASTRUCTURE HANDLER ──
function handleData(d) {
  if (!d) return;

  // Environment Temperature Parsing (DHT11)
  var temp = parseFloat(d.temp) || 0;
  if (temp < S.tempMin) S.tempMin = temp; if (temp > S.tempMax) S.tempMax = temp;
  setGauge('arc-temp','val-temp', temp, 0, 50, 1);
  setText('temp-min', S.tempMin.toFixed(1)+'°C'); setText('temp-now', temp.toFixed(1)+'°C'); setText('temp-max', S.tempMax.toFixed(1)+'°C');

  // Relative Air Humidity Parsing (DHT11)
  var hum = parseFloat(d.humidity || d.hum) || 0;
  if (hum < S.humMin) S.humMin = hum; if (hum > S.humMax) S.humMax = hum;
  setGauge('arc-hum','val-hum', hum, 0, 100, 0);
  setText('hum-min', S.humMin.toFixed(0)+'%'); setText('hum-now', hum.toFixed(0)+'%'); setText('hum-max', S.humMax.toFixed(0)+'%');

  // Main Reservoir Water Level Parsing (Ultrasonic)
  var tank = parseFloat(d.tank) || 0;
  setGauge('arc-tank','val-tank', tank, 0, 100, 0);
  setText('tank-now', tank.toFixed(0)+'%');

  // Soil Moisture Tracking (Kalman Filter Data Sub-node)
  var soil = parseFloat(d.soil) || 0;
  var thresh = parseInt(d.threshold) || 65;
  setGauge('arc-soil','val-soil', soil, 0, 100, 0);
  setNeedle('thresh-needle', thresh, 75, 85, 60);
  setText('soil-now', soil.toFixed(0)+'%');
  setText('soil-thresh', thresh+'%');
  S.lastThresh = thresh;

  // Secondary Crop-line Water Level Transducer (A1 Node)
  var wlvl = parseInt(d.wlvl || d.water_lvl) || 0;
  setGauge('arc-wlvl','val-wlvl', wlvl, 0, 100, 0);
  setText('wlvl-now', wlvl+'%');

  // Actuator Control Loop Calculations (PID Output Profile)
  var pid = parseFloat(d.pid || d.pid_out) || 0;
  setGauge('arc-pid','val-pid', pid, 0, 100, 1);
  setText('pid-now', pid.toFixed(1)+'%');

  // Daily Atmospheric Physics Profiles (Evapotranspiration Estimation)
  var et = parseFloat(d.et0 || d.et_daily) || 5.2;
  var wbal = parseFloat(d.wbal || d.water_bal) || -1.4;
  setGauge('arc-et','val-et', et, 0, 15, 2);
  setText('et-now', et.toFixed(2)+' mm');
  setText('wbal-now', wbal.toFixed(1)+' mm');

  setText('irrig-count', d.events_today || d.irrig_count || 0);

  // Synchronize System Operational Mode State
  if (d.mode && d.mode !== S.sysMode) {
    S.sysMode = d.mode;
    var bA = document.getElementById('btnAuto'), bM = document.getElementById('btnManual');
    if (bA) bA.className = 'ctrl-btn btn-c' + (S.sysMode === 'AUTO' ? ' btn-active-c' : '');
    if (bM) bM.className = 'ctrl-btn btn-p' + (S.sysMode === 'MANUAL' ? ' btn-active-p' : '');
  }

  // Actuator Dynamic Relays Realtime Validation
  S.pump  = (d.pump == 1 || d.pump === true);
  S.valve = (d.valve == 1 || d.valve === true);
  updateActUI();
  updateLEDs(tank);

  // Agronomic Timeline Monitoring Metadata
  var stage = d.stage || 'Vegetative';
  var day   = d.day   || 24;
  setText('sys-stage',  stage.toUpperCase());
  setText('sys-day',    day + ' Days');
  setText('sys-thresh', thresh + '%');
  setText('sys-wbal',   wbal.toFixed(1) + ' mm');
  setText('sys-rain',   d.rain ? 'RAINING' : 'NO RAIN');
  setText('stage-pill', stage.toUpperCase() + ' STAGE');
  setText('last-update', new Date().toLocaleTimeString('en-US',{hour12:false}));

  // System Hardware Structural Diagnostics (Fault Supervision)
  var fault = (d.fault == 1 || d.fault === true || d.fault === "SYSTEM_ERR");
  var faultEl = document.getElementById('sys-fault');
  if (faultEl) { faultEl.textContent = fault ? '⚠ FAULT DETECTED' : 'NONE'; faultEl.className = 'data-val ' + (fault ? 'c-red' : 'c-green'); }
  var faultPill = document.getElementById('fault-pill');
  if (faultPill) faultPill.style.display = fault ? 'inline-flex' : 'none';

  // State Badges Text Insertion (Synced strictly with modern CSS keywords)
  setText('pump-badge',  S.pump  ? 'RUNNING' : 'STOPPED');
  var pBadge = document.getElementById('pump-badge');
  if (pBadge) pBadge.className = S.pump ? 'val green' : 'val red';

  setText('valve-badge', S.valve ? 'OPEN'    : 'CLOSED');
  var vBadge = document.getElementById('valve-badge');
  if (vBadge) vBadge.className = S.valve ? 'val green' : 'val orange';

  setText('rain-badge',  d.rain  ? 'WET'     : 'DRY');
  var rBadge = document.getElementById('rain-badge');
  if (rBadge) rBadge.className = d.rain ? 'val blue' : 'val yellow';

  // Evaluates Sensor Health Grid Status Triggers 
  setSensorDot('dot-soil',  d.soil_ok !== false);
  setSensorDot('dot-rain',  d.rain_ok !== false);
  setSensorDot('dot-dht',   d.dht_ok !== false);
  setSensorDot('dot-ultra', d.ultra_ok !== false);
  setSensorDot('dot-tank',  d.tank_ok !== false);
  setSensorDot('dot-water', d.water_ok !== false);

  pushPoint(temp, hum, soil, thresh);
  checkAlerts(d, thresh);
  updateRecommendations(d, thresh);
}

// ── RULE-BASED INTELLIGENCE ENGINE ADVISORY LOGIC ──
function updateRecommendations(d, thresh) {
  var container = document.getElementById('recommendations-content');
  if (!container) return;
  
  var msgs = [];
  var tank = parseFloat(d.tank) || 0;
  var soil = parseFloat(d.soil) || 0;
  var temp = parseFloat(d.temp) || 0;
  var rain = d.rain === 1 || d.rain === true;
  var fault = d.fault === 1 || d.fault === true || d.fault === "SYSTEM_ERR";
  var pump = d.pump === 1 || d.pump === true;

  // 1. Refilling & Tank Storage Rules
  if (tank > 20 && tank <= 26) {
    msgs.push({type: 'info', text: 'ℹ️ <strong>Tank Refilling Prediction:</strong> Water level has reached ' + tank.toFixed(0) + '% and continues to decline. The Refilling Pump is projected to trigger automatically shortly.'});
  } else if (tank <= 20 && pump) {
    msgs.push({type: 'success', text: '🟢 <strong>Active Refilling:</strong> Water level is below 20%. The Refilling Pump is actively operating (ON) to replenish the main storage tank.'});
  } else if (tank <= 20 && !pump) {
    msgs.push({type: 'critical', text: '🚨 <strong>Refilling Fault:</strong> Water level is below 20% but the Refilling Pump remains OFF. Inspect wiring or switch to Manual Control to prevent dry-out.'});
  }

  // 2. Irrigation & Soil Moisture Rules
  if (soil <= thresh && pump) {
    msgs.push({type: 'success', text: '💧 <strong>Field Irrigation Active:</strong> Soil moisture has reached the lower threshold limit. Irrigation Pump is active (ON) to restore optimal moisture.'});
  } else if (temp >= 32) {
    msgs.push({type: 'warning', text: '🔥 <strong>Thermal Stress Warning:</strong> Ambient temperatures are exceptionally high (' + temp.toFixed(1) + '°C). Foliar transpiration is elevated; monitoring root-zone uptake.'});
  }

  // 3. Overflow Protection & Spill Rules
  if (tank >= 85 && tank <= 95 && pump) {
    msgs.push({type: 'info', text: '📈 <strong>Capacity Forecast:</strong> Tank level is at ' + tank.toFixed(0) + '%. Projected to reach 100% capacity shortly for automatic pump shutdown.'});
  } else if (tank >= 98 && pump) {
    msgs.push({type: 'critical', text: '🚨 <strong>CRITICAL OVERFLOW RISK:</strong> Tank is fully saturated, but Refilling Pump remains ON! Immediately shut down pump manually.'});
  } else if (tank >= 100 && !pump) {
    msgs.push({type: 'success', text: '🟢 <strong>Tank Secure Status:</strong> Storage tank has reached 100% capacity. Refilling Pump automatically deactivated to prevent overflow.'});
  }

  if (d.water_leak || d.spill_detected) {
    msgs.push({type: 'critical', text: '⚠️ <strong>External Spillage Alert:</strong> Secondary safety sensor (WATER1 / A1) detected water outside containment. Pumping operations suspended.'});
  }

  if (fault) {
    msgs.push({type: 'critical', text: '🔴 <strong>Hardware Fault Detected:</strong> System supervisor reported structural fault. Run diagnostic verification.'});
  }

  if (msgs.length === 0) {
    msgs.push({type: 'info', text: '✅ <strong>System Stable:</strong> All hydrological, thermal, and mechanical parameters are operating within nominal academic thresholds.'});
  }

  // Render HTML to DOM
  container.innerHTML = msgs.map(function(m) {
    var borderCol = m.type === 'critical' ? '#ef4444' : (m.type === 'warning' ? '#f59e0b' : (m.type === 'success' ? '#10b981' : '#0077cc'));
    return '<div class="recommendation-item" style="border-left-color: ' + borderCol + ';"><span>' + m.text + '</span></div>';
  }).join('');
}

// ── MAIN RESERVOIR MULTI-LED STRIP DRIVER ──
function updateLEDs(tankPct) {
  ['red','yellow','green','blue','white'].forEach(function(c){
    var b=document.querySelector('#led-'+c+' .led-bulb'); if(b) b.classList.remove('on');
  });
  var active = '';
  if      (tankPct < 20) active = 'red';
  else if (tankPct < 40) active = 'yellow';
  else if (tankPct < 60) active = 'green';
  else if (tankPct < 80) active = 'blue';
  else                   active = 'white';
  var bulb = document.querySelector('#led-'+active+' .led-bulb');
  if (bulb) bulb.classList.add('on');
}

// ── EMERGENCY CRITICAL ALERT BROADCAST BANNER ──
function checkAlerts(d, thresh) {
  var msgs = [];
  if (d.tank <= 20)  msgs.push('⚠ Tank level low (' + d.tank + '%)');
  if (d.soil >= thresh) msgs.push('⚠ Soil critical dry (' + d.soil + '% ≥ threshold ' + thresh + '%)');
  if (d.temp >= 38)  msgs.push('⚠ Thermal threshold breach (' + d.temp + '°C)');
  if (d.rain)        msgs.push('ℹ Rain precipitation detected — irrigation loops suspended');
  if (d.fault)       msgs.push('🔴 Hardware structural fault detected — run diagnostic validation');

  var banner = document.getElementById('alertBanner');
  var text   = document.getElementById('alertText');
  if (msgs.length > 0) {
    text.textContent = msgs.join('   |   ');
    banner.style.display = 'flex';
  } else {
    banner.style.display = 'none';
  }
}

// ── CORE CLOUD CONNECTION INTERFACE ──
function connectFirebase() {
  setConnStatus('connecting');
  
  database.ref('/live_data').on('value', function(snapshot) {
    var data = snapshot.val();
    if(data) {
      setConnStatus('connected');
      handleData(data);
    }
  }, function(error) {
    console.error("Firebase database asynchronous stream error:", error);
    setConnStatus('disconnected');
  });
}

// ── SYSTEM ACTUATOR MANUAL COMMAND CONTROL DISPATCHERS ──
function sendCmd(cmd) {
  if (!S.connected) return;
  
  if (cmd === 'PUMP_ON')   database.ref('/live_data').update({ pump: 1 });
  if (cmd === 'PUMP_OFF')  database.ref('/live_data').update({ pump: 0 });
  if (cmd === 'VALVE_ON')  database.ref('/live_data').update({ valve: 1 });
  if (cmd === 'VALVE_OFF') database.ref('/live_data').update({ valve: 0 });
}

function sendMode(m) {
  if (!S.connected) return;
  database.ref('/live_data').update({ mode: m });
}

// ── RUNTIME GRAPHICAL INTERFACE MANIPULATION HELPERS ──
function setText(id, val) { var el=document.getElementById(id); if(el) el.textContent=val; }

function setSensorDot(id, ok) { 
  var el=document.getElementById(id); 
  if(el) el.className='sensor-dot' + (ok ? '' : ' err'); 
}

function updateActUI() {
  var pt=document.getElementById('pump-tog'),  pl=document.getElementById('pump-lbl');
  var vt=document.getElementById('valve-tog'), vl=document.getElementById('valve-lbl');
  if(pt) pt.className='toggle '+(S.pump ?'on':'off');
  if(vt) vt.className='toggle '+(S.valve?'on':'off');
  if(pl){ pl.textContent=S.pump ?'ON':'OFF'; pl.className='act-label '+(S.pump ?'c-green':'c-orange'); }
  if(vl){ vl.textContent=S.valve?'OPEN':'CLOSED'; vl.className='act-label '+(S.valve?'c-green':'c-orange'); }
}

function setConnStatus(s) {
  S.connected=(s==='connected');
  var pill=document.getElementById('conn-pill'), dot=document.getElementById('conn-dot'), lbl=document.getElementById('conn-label');
  if(!pill) return;
  if(s=='connected')     { pill.className='pill pill-green';  lbl.textContent='ONLINE (CLOUD)'; if(dot) dot.style.background='#10b981'; }
  if(s=='connecting')    { pill.className='pill pill-yellow'; lbl.textContent='CONNECTING CLOUD...'; }
  if(s=='disconnected')  { pill.className='pill pill-red';    lbl.textContent='DISCONNECTED'; }
  document.querySelectorAll('.ctrl-btn').forEach(function(b){ b.disabled=!S.connected; });
}

// Initial Boot Strapping Hooks
window.addEventListener('load', function(){ 
  setConnStatus('disconnected'); 
  connectFirebase(); 
});

```