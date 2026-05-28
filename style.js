// ============================================================
//  MUST SMART FARM DASHBOARD  —  script.js
//  Matches ESP32 JSON payload 1-to-1
// ============================================================

var CFG = {
  mqttHost:    '192.168.1.100',
  mqttPort:    9001,
  mqttClient:  'dash_' + Math.random().toString(16).substr(2,6),
  topicSensors: 'mustfarm/sensors',   
  topicCommand: 'mustfarm/command',   
  wsPort:      81,                    
  maxPoints:   40                     
};

var S = {
  connected: false,
  mode: 'ws',          
  pump: false, valve: false,
  sysMode: 'AUTO',
  tempMin: 999, tempMax: -999,
  humMin:  999, humMax:  -999,
  tempHist:  [], humHist:  [],
  soilHist:  [], threshHist: [],
  timeLabels: [],
  lastThresh: 65
};

var mqttClient = null;
var wsClient   = null;

// ── CLOCK ──
function tick() {
  var el = document.getElementById('clock');
  if (el) el.textContent = new Date().toLocaleTimeString('en-US', {hour12:false});
}
tick(); setInterval(tick, 1000);

// ── GAUGE ENGINE ──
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
    l.setAttribute('stroke', isMaj?'#1a3050':'#0e2d4d');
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

// Init Ticks
['ticks-temp','ticks-hum','ticks-tank','ticks-soil','ticks-wlvl','ticks-pid','ticks-et'].forEach(function(id) {
  drawTicks(id, 75, 85, 60, 10);
});

setNeedle('tank-low-needle', 20, 75, 85, 60);
setNeedle('pid-thresh', 30, 75, 85, 60);

// ── CHART ENGINE ──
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

    // Grid
    ctx.strokeStyle='rgba(14,45,77,.8)'; ctx.lineWidth=1;
    for (var i=0;i<=4;i++){
      var y=pad.t+(i/4)*ch;
      ctx.beginPath(); ctx.moveTo(pad.l,y); ctx.lineTo(pad.l+cw,y); ctx.stroke();
      ctx.fillStyle='#2a4a6a'; ctx.font='9px Orbitron,monospace'; ctx.textAlign='right';
      ctx.fillText(Math.round(max-(i/4)*(max-min)), pad.l-3, y+3);
    }

    // X labels
    if (opts.labels && opts.labels.length===n) {
      ctx.fillStyle='#2a4a6a'; ctx.font='7px Exo 2,sans-serif'; ctx.textAlign='center';
      var step=Math.max(1,Math.floor(n/6));
      for (var j=0;j<n;j+=step)
        ctx.fillText(opts.labels[j], pad.l+(j/(n-1))*cw, H-pad.b+11);
    }

    // Dynamic Threshold Line
    if (opts.threshData && opts.threshData.length===n) {
      for (var k=0;k<n-1;k++){
        var ty1=pad.t+((max-opts.threshData[k])/(max-min))*ch;
        var ty2=pad.t+((max-opts.threshData[k+1])/(max-min))*ch;
        var tx1=pad.l+(k/(n-1))*cw, tx2=pad.l+((k+1)/(n-1))*cw;
        ctx.strokeStyle='rgba(255,215,0,.5)'; ctx.setLineDash([4,4]); ctx.lineWidth=1.2;
        ctx.beginPath(); ctx.moveTo(tx1,ty1); ctx.lineTo(tx2,ty2); ctx.stroke();
      }
      ctx.setLineDash([]);
    }

    // Datasets
    datasets.forEach(function(ds){
      var pts=ds.data.map(function(v,i){
        return {x:pad.l+(i/(n-1))*cw, y:pad.t+((max-v)/(max-min))*ch};
      });
      var g2=ctx.createLinearGradient(0,pad.t,0,pad.t+ch);
      g2.addColorStop(0,ds.color+'40'); g2.addColorStop(1,ds.color+'00');
      ctx.beginPath(); ctx.moveTo(pts[0].x,pad.t+ch);
      pts.forEach(function(p){ctx.lineTo(p.x,p.y);});
      ctx.lineTo(pts[n-1].x,pad.t+ch); ctx.closePath();
      ctx.fillStyle=g2; ctx.fill();
      ctx.beginPath();
      pts.forEach(function(p,i){if(i===0)ctx.moveTo(p.x,p.y);else ctx.lineTo(p.x,p.y);});
      ctx.strokeStyle=ds.color; ctx.lineWidth=2; ctx.lineJoin='round';
      ctx.shadowColor=ds.color; ctx.shadowBlur=6; ctx.stroke(); ctx.shadowBlur=0;
      ctx.fillStyle=ds.color;
      pts.forEach(function(p){ctx.beginPath();ctx.arc(p.x,p.y,2.5,0,Math.PI*2);ctx.fill();});
    });
  }

  chartFns[id]=render; render();
  window.addEventListener('resize',render);
}

initChart('c-temp',[{data:S.tempHist, color:'#ff7b00'},{data:S.humHist, color:'#00d4ff'}],{min:0,max:100,labels:S.timeLabels});
initChart('c-soil',[{data:S.soilHist, color:'#00ff88'}],{min:0,max:100,labels:S.timeLabels,threshData:S.threshHist});

function redrawCharts(){Object.keys(chartFns).forEach(function(id){chartFns[id]();});}

function pushPoint(temp,hum,soil,thresh){
  var lbl=new Date().toLocaleTimeString('en-US',{hour12:false,hour:'2-digit',minute:'2-digit'});
  S.tempHist.push(temp);  S.humHist.push(hum); S.soilHist.push(soil); S.threshHist.push(thresh); S.timeLabels.push(lbl);
  if(S.tempHist.length>CFG.maxPoints){
    S.tempHist.shift();S.humHist.shift();S.soilHist.shift();S.threshHist.shift();S.timeLabels.shift();
  }
  redrawCharts();
}

// ── DATA HANDLER ──
function handleData(payload) {
  var d;
  try { d = JSON.parse(payload); } catch(e) { return; }

  var temp = parseFloat(d.temp) || 0;
  if (temp < S.tempMin) S.tempMin = temp; if (temp > S.tempMax) S.tempMax = temp;
  setGauge('arc-temp','val-temp', temp, 0, 50, 1);
  setText('temp-min', S.tempMin.toFixed(1)+'°'); setText('temp-now', temp.toFixed(1)+'°'); setText('temp-max', S.tempMax.toFixed(1)+'°');

  var hum = parseFloat(d.hum) || 0;
  if (hum < S.humMin) S.humMin = hum; if (hum > S.humMax) S.humMax = hum;
  setGauge('arc-hum','val-hum', hum, 0, 100, 0);
  setText('hum-min', S.humMin.toFixed(0)+'%'); setText('hum-now', hum.toFixed(0)+'%'); setText('hum-max', S.humMax.toFixed(0)+'%');

  var tank = parseFloat(d.tank) || 0;
  setGauge('arc-tank','val-tank', tank, 0, 100, 0);
  setText('tank-now', tank.toFixed(0)+'%');

  var soil = parseFloat(d.soil) || 0;
  var thresh = parseInt(d.threshold) || 65;
  setGauge('arc-soil','val-soil', soil, 0, 100, 0);
  setNeedle('thresh-needle', thresh, 75, 85, 60);
  setText('soil-now', soil.toFixed(0)+'%');
  setText('soil-thresh', thresh+'%');
  S.lastThresh = thresh;

  var wlvl = parseInt(d.water_lvl) || 0;
  setGauge('arc-wlvl','val-wlvl', wlvl, 0, 100, 0);
  setText('wlvl-now', wlvl+'%');

  var pid = parseFloat(d.pid_out) || 0;
  setGauge('arc-pid','val-pid', pid, 0, 100, 1);
  setText('pid-now', pid.toFixed(1));

  var et = parseFloat(d.et_daily) || 0;
  var wbal = parseFloat(d.water_bal) || 0;
  setGauge('arc-et','val-et', et, 0, 15, 2);
  setText('et-now', et.toFixed(2)+'mm');
  setText('wbal-now', wbal.toFixed(1)+'mm');

  setText('irrig-count', d.irrig_count || 0);

  S.pump  = d.pump  ? true : false;
  S.valve = d.valve ? true : false;
  updateActUI();
  updateLEDs(tank);

  var stage = d.stage || '--';
  var day   = d.day   || 0;
  setText('sys-stage',  stage);
  setText('sys-day',    day + ' days');
  setText('sys-thresh', thresh + '%');
  setText('sys-wbal',   wbal.toFixed(1) + ' mm');
  setText('sys-rain',   d.rain ? 'RAIN DETECTED' : 'NO RAIN');
  setText('stage-pill', 'DAY ' + day + ' \u2014 ' + stage.toUpperCase());
  setText('last-update', new Date().toLocaleTimeString('en-US',{hour12:false}));

  var fault = d.fault ? true : false;
  var faultEl = document.getElementById('sys-fault');
  if (faultEl) { faultEl.textContent = fault ? 'DETECTED' : 'NONE'; faultEl.className = 'data-val ' + (fault ? 'c-red' : 'c-green'); }
  var faultPill = document.getElementById('fault-pill');
  if (faultPill) faultPill.style.display = fault ? 'flex' : 'none';

  setText('pump-badge',  d.pump  ? 'ON'   : 'OFF');
  setText('valve-badge', d.valve ? 'OPEN' : 'CLOSED');
  setText('rain-badge',  d.rain  ? 'YES'  : 'NO');

  setSensorDot('dot-soil',  d.soil_ok);
  setSensorDot('dot-rain',  d.rain_ok);
  setSensorDot('dot-dht',   d.dht_ok);
  setSensorDot('dot-ultra', d.ultra_ok);
  setSensorDot('dot-tank',  d.tank_ok);

  pushPoint(temp, hum, soil, thresh);
  checkAlerts(d);
}

// ── LED VISUALS ──
function updateLEDs(tankPct) {
  ['red','yellow','green','blue','white'].forEach(function(c){
    var b=document.querySelector('.led-bulb.'+c); if(b) b.classList.remove('on');
  });
  var active = '';
  if      (tankPct < 20) active = 'red';
  else if (tankPct < 40) active = 'yellow';
  else if (tankPct < 60) active = 'green';
  else if (tankPct < 80) active = 'blue';
  else                   active = 'white';
  var bulb = document.querySelector('.led-bulb.'+active);
  if (bulb) bulb.classList.add('on');
}

// ── ALERTS ──
function checkAlerts(d) {
  var msgs = [];
  if (d.tank    <= 20)  msgs.push('⚠ Tank low (' + d.tank + '%)');
  if (d.soil    >= d.threshold) msgs.push('⚠ Soil dry (' + d.soil + '% ≥ threshold ' + d.threshold + '%)');
  if (d.temp    >= 38)  msgs.push('⚠ High temp (' + d.temp + '°C)');
  if (d.rain)           msgs.push('ℹ Rain detected — irrigation paused');
  if (d.fault)          msgs.push('🔴 System fault detected — check sensors');

  var banner = document.getElementById('alertBanner');
  var text   = document.getElementById('alertText');
  if (msgs.length > 0) {
    text.textContent = msgs.join('   |   ');
    banner.style.display = 'flex';
  } else {
    banner.style.display = 'none';
  }
}

// ── CONNECTION — WebSocket ──
function connectWS() {
  var ip   = document.getElementById('brokerIP').value || '192.168.1.100';
  var port = document.getElementById('connPort').value  || '81';
  setConnStatus('connecting');
  try {
    wsClient = new WebSocket('ws://' + ip + ':' + port);
    wsClient.onopen    = function(){ setConnStatus('connected'); };
    wsClient.onmessage = function(e){ handleData(e.data); };
    wsClient.onclose   = function(){ setConnStatus('disconnected'); setTimeout(connectWS, 5000); };
    wsClient.onerror   = function(){ setConnStatus('disconnected'); };
  } catch(e) { setConnStatus('disconnected'); }
}

function sendWS(msg) {
  if (wsClient && wsClient.readyState === WebSocket.OPEN) wsClient.send(msg);
}

// ── CONNECTION — MQTT ──
function connectMQTT() {
  var host = document.getElementById('brokerIP').value || CFG.mqttHost;
  var port = parseInt(document.getElementById('connPort').value) || CFG.mqttPort;
  setConnStatus('connecting');
  try {
    mqttClient = new Paho.MQTT.Client(host, port, CFG.mqttClient);
    mqttClient.onConnectionLost = function(){ setConnStatus('disconnected'); setTimeout(connectMQTT,5000); };
    mqttClient.onMessageArrived = function(m){ if(m.destinationName===CFG.topicSensors) handleData(m.payloadString); };
    mqttClient.connect({
      onSuccess: function(){ setConnStatus('connected'); mqttClient.subscribe(CFG.topicSensors); },
      onFailure: function(){ setConnStatus('disconnected'); setTimeout(connectMQTT,5000); },
      useSSL: false, timeout: 5
    });
  } catch(e){ setConnStatus('disconnected'); }
}

function sendMQTT(msg) {
  if (!mqttClient || !mqttClient.isConnected()) return;
  var m = new Paho.MQTT.Message(msg); m.destinationName = CFG.topicCommand; m.qos = 1; mqttClient.send(m);
}

function sendCmd(cmd) {
  if (S.mode === 'mqtt') sendMQTT(cmd); else sendWS(cmd);
  if (cmd==='PUMP_ON')   { S.pump=true;  updateActUI(); }
  if (cmd==='PUMP_OFF')  { S.pump=false; updateActUI(); }
  if (cmd==='VALVE_ON')  { S.valve=true; updateActUI(); }
  if (cmd==='VALVE_OFF') { S.valve=false;updateActUI(); }
}

function sendMode(m) {
  S.sysMode = m; sendCmd('MODE_' + m);
  var bA=document.getElementById('btnAuto'), bM=document.getElementById('btnManual');
  if(bA) bA.className='ctrl-btn btn-c'+(m==='AUTO'?' btn-active-c':'');
  if(bM) bM.className='ctrl-btn btn-p'+(m==='MANUAL'?' btn-active-p':'');
}

// ── UI HELPERS ──
function setText(id, val) { var el=document.getElementById(id); if(el) el.textContent=val; }
function setSensorDot(id, ok) { var el=document.getElementById(id); if(el) el.className='sensor-dot' + (ok ? '' : ' err'); }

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
  if(!pill)return;
  if(s==='connected')    { pill.className='pill pill-green';  lbl.textContent='CONNECTED'; }
  if(s==='connecting')   { pill.className='pill pill-yellow'; lbl.textContent='CONNECTING...'; }
  if(s==='disconnected') { pill.className='pill pill-red';    lbl.textContent='DISCONNECTED'; }
  document.querySelectorAll('.ctrl-btn').forEach(function(b){ b.disabled=!S.connected; });
}

function toggleConnBar() { var bar=document.getElementById('connBar'); bar.style.display=(bar.style.display==='none')?'flex':'none'; }

function connectNow() {
  S.mode = document.getElementById('connMode').value;
  if(mqttClient && mqttClient.isConnected()) mqttClient.disconnect();
  if(wsClient) wsClient.close();
  if(S.mode==='mqtt') connectMQTT(); else connectWS();
}

window.addEventListener('load', function(){ setConnStatus('disconnected'); connectWS(); });