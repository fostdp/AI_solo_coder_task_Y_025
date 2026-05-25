class PollutionSimulator {
  constructor() {
    this.canvas = document.getElementById('simCanvas');
    this.ctx = this.canvas.getContext('2d');
    this.gridWidth = 100;
    this.gridHeight = 50;
    this.cellWidth = this.canvas.width / this.gridWidth;
    this.cellHeight = this.canvas.height / this.gridHeight;
    
    this.concentration = this.createGrid();
    this.timeStep = 0;
    this.isRunning = false;
    this.currentSimulationId = null;
    
    this.params = {
      name: '污染物扩散模拟_01',
      source_concentration: 100,
      flow_direction: 0,
      flow_velocity: 1,
      dispersion_x: 1,
      dispersion_y: 0.5,
      porosity: 0.3,
      gridWidth: this.gridWidth,
      gridHeight: this.gridHeight,
      dx: 1,
      dy: 1,
      dt: 0.1
    };
    
    this.worker = null;
    this.workerReady = false;
    this.pendingConcentration = null;
    this.renderFrameId = null;
    
    this.frameCount = 0;
    this.lastFpsUpdate = performance.now();
    this.currentFps = 0;
    this.contourPerformance = { draws: 0, avgTime: 0 };
    
    this.contourQuality = 'high';
    this.gradientField = null;
    
    this.initColorBar();
    this.initWorker();
    this.bindEvents();
    this.renderLoop();
  }

  createGrid() {
    const grid = [];
    for (let i = 0; i < this.gridHeight; i++) {
      grid[i] = new Array(this.gridWidth).fill(0);
    }
    return grid;
  }

  initColorBar() {
    const colorBar = document.getElementById('colorBar');
    const colors = ['#00ff00', '#ffff00', '#ff9900', '#ff3300', '#990000'];
    colorBar.innerHTML = '';
    colors.forEach(color => {
      const segment = document.createElement('div');
      segment.className = 'color-segment';
      segment.style.background = color;
      colorBar.appendChild(segment);
    });
  }

  initWorker() {
    if (typeof Worker !== 'undefined') {
      try {
        this.worker = new Worker('simulation.worker.js');
        
        this.worker.onmessage = (e) => {
          this.handleWorkerMessage(e.data);
        };
        
        this.worker.onerror = (error) => {
          console.error('Worker错误:', error);
          this.workerReady = false;
        };
        
        this.worker.postMessage({
          type: 'init',
          params: this.params
        });
      } catch (e) {
        console.error('创建Worker失败:', e);
        this.workerReady = false;
      }
    } else {
      console.warn('浏览器不支持Web Worker，将在主线程计算');
      this.workerReady = false;
    }
  }

  handleWorkerMessage(data) {
    const workerStatusEl = document.getElementById('workerStatus');
    
    switch (data.type) {
      case 'initialized':
        this.workerReady = true;
        this.concentration = data.concentration;
        workerStatusEl.textContent = '就绪';
        workerStatusEl.style.color = '#00ff00';
        this.drawAquifer();
        break;
      case 'update':
        this.timeStep = data.timeStep;
        this.concentration = data.concentration;
        this.updateInfo(data);
        break;
      case 'reset':
        this.timeStep = 0;
        this.concentration = data.concentration;
        workerStatusEl.textContent = '已重置';
        workerStatusEl.style.color = '#ffaa00';
        this.updateInfo({ maxConc: this.params.source_concentration });
        break;
      case 'error':
        console.error('Worker内部错误:', data);
        workerStatusEl.textContent = '错误';
        workerStatusEl.style.color = '#ff4444';
        break;
    }
  }

  renderLoop() {
    this.frameCount++;
    const now = performance.now();
    if (now - this.lastFpsUpdate >= 1000) {
      this.currentFps = Math.round(this.frameCount * 1000 / (now - this.lastFpsUpdate));
      document.getElementById('renderFps').textContent = this.currentFps + ' FPS';
      this.frameCount = 0;
      this.lastFpsUpdate = now;
    }
    
    this.drawAquifer();
    this.renderFrameId = requestAnimationFrame(() => this.renderLoop());
  }

  getColor(conc, maxConc) {
    if (maxConc === 0) return 'rgba(100, 150, 200, 0)';
    const ratio = conc / maxConc;
    
    if (ratio < 0.01) return 'rgba(100, 150, 200, 0.1)';
    if (ratio < 0.05) return 'rgba(0, 255, 100, 0.3)';
    if (ratio < 0.15) return 'rgba(150, 255, 0, 0.5)';
    if (ratio < 0.3) return 'rgba(255, 255, 0, 0.6)';
    if (ratio < 0.5) return 'rgba(255, 180, 0, 0.7)';
    if (ratio < 0.75) return 'rgba(255, 100, 0, 0.8)';
    return 'rgba(255, 0, 0, 0.9)';
  }

  drawAquifer() {
    this.ctx.clearRect(0, 0, this.canvas.width, this.canvas.height);
    
    const soilGradient = this.ctx.createLinearGradient(0, 0, 0, this.canvas.height);
    soilGradient.addColorStop(0, '#4a6741');
    soilGradient.addColorStop(0.3, '#6b8e6b');
    soilGradient.addColorStop(0.6, '#8fbc8f');
    soilGradient.addColorStop(1, '#b0c4de');
    
    this.ctx.fillStyle = soilGradient;
    this.ctx.fillRect(0, 0, this.canvas.width, this.canvas.height);
    
    this.ctx.strokeStyle = 'rgba(255, 255, 255, 0.1)';
    this.ctx.lineWidth = 0.5;
    for (let i = 0; i < this.gridWidth; i++) {
      this.ctx.beginPath();
      this.ctx.moveTo(i * this.cellWidth, 0);
      this.ctx.lineTo(i * this.cellWidth, this.canvas.height);
      this.ctx.stroke();
    }
    for (let i = 0; i < this.gridHeight; i++) {
      this.ctx.beginPath();
      this.ctx.moveTo(0, i * this.cellHeight);
      this.ctx.lineTo(this.canvas.width, i * this.cellHeight);
      this.ctx.stroke();
    }
    
    const sourceX = Math.floor(this.gridWidth / 4);
    const sourceY = Math.floor(this.gridHeight / 2);
    
    this.ctx.beginPath();
    this.ctx.arc(
      sourceX * this.cellWidth + this.cellWidth / 2,
      sourceY * this.cellHeight + this.cellHeight / 2,
      this.cellWidth * 2,
      0,
      Math.PI * 2
    );
    this.ctx.fillStyle = 'rgba(255, 50, 50, 0.8)';
    this.ctx.fill();
    this.ctx.strokeStyle = '#fff';
    this.ctx.lineWidth = 2;
    this.ctx.stroke();
    
    this.ctx.fillStyle = '#fff';
    this.ctx.font = '14px Microsoft YaHei';
    this.ctx.fillText('污染源', sourceX * this.cellWidth - 15, sourceY * this.cellHeight - 15);
    
    this.drawConcentration();
    this.drawContoursAdaptive();
  }

  drawConcentration() {
    for (let i = 0; i < this.gridHeight; i++) {
      for (let j = 0; j < this.gridWidth; j++) {
        const conc = this.concentration[i]?.[j] || 0;
        if (conc > 0.1) {
          this.ctx.fillStyle = this.getColor(conc, this.params.source_concentration);
          this.ctx.fillRect(
            j * this.cellWidth,
            i * this.cellHeight,
            this.cellWidth,
            this.cellHeight
          );
        }
      }
    }
  }

  computeGradientField() {
    const gradient = [];
    for (let i = 0; i < this.gridHeight; i++) {
      gradient[i] = [];
      for (let j = 0; j < this.gridWidth; j++) {
        const c = this.concentration[i]?.[j] || 0;
        const cRight = this.concentration[i]?.[j + 1] || 0;
        const cDown = this.concentration[i + 1]?.[j] || 0;
        const cLeft = j > 0 ? (this.concentration[i]?.[j - 1] || 0) : 0;
        const cUp = i > 0 ? (this.concentration[i - 1]?.[j] || 0) : 0;
        
        const gradX = (cRight - cLeft) / 2;
        const gradY = (cDown - cUp) / 2;
        const magnitude = Math.sqrt(gradX * gradX + gradY * gradY);
        
        gradient[i][j] = {
          magnitude,
          gradX,
          gradY,
          angle: Math.atan2(gradY, gradX)
        };
      }
    }
    return gradient;
  }

  getSubdivisionLevel(gradientMag, quality = 'high') {
    const thresholds = {
      high: [0.5, 2, 5, 10],
      medium: [1, 3, 7],
      low: [2, 5]
    };
    
    const t = thresholds[quality] || thresholds.medium;
    
    if (gradientMag > t[t.length - 1]) return 4;
    if (gradientMag > t[t.length - 2]) return 3;
    if (gradientMag > t[t.length - 3]) return 2;
    if (gradientMag > t[0]) return 1;
    return 0;
  }

  lerp(a, b, t) {
    return a + (b - a) * t;
  }

  findIntersection(c00, c01, c10, c11, level, x0, y0, x1, y1) {
    const interpolate = (v1, v2, p1, p2) => {
      if (Math.abs(v2 - v1) < 0.001) return p1;
      return p1 + (level - v1) / (v2 - v1) * (p2 - p1);
    };
    
    const points = [];
    
    if ((c00 > level) !== (c10 > level)) {
      const x = interpolate(c00, c10, x0, x1);
      points.push({ x, y: y0, edge: 'top' });
    }
    
    if ((c10 > level) !== (c11 > level)) {
      const y = interpolate(c10, c11, y0, y1);
      points.push({ x: x1, y, edge: 'right' });
    }
    
    if ((c01 > level) !== (c11 > level)) {
      const x = interpolate(c01, c11, x0, x1);
      points.push({ x, y: y1, edge: 'bottom' });
    }
    
    if ((c00 > level) !== (c01 > level)) {
      const y = interpolate(c00, c01, y0, y1);
      points.push({ x: x0, y, edge: 'left' });
    }
    
    return points;
  }

  drawContoursAdaptive() {
    const startTime = performance.now();
    const levels = [0.05, 0.15, 0.3, 0.5, 0.75].map(r => r * this.params.source_concentration);
    const colors = ['rgba(0, 255, 100, 0.8)', 'rgba(255, 255, 0, 0.8)', 'rgba(255, 150, 0, 0.8)', 'rgba(255, 50, 0, 0.8)', 'rgba(150, 0, 0, 0.8)'];
    
    this.ctx.lineCap = 'round';
    this.ctx.lineJoin = 'round';
    this.gradientField = this.computeGradientField();
    
    levels.forEach((level, idx) => {
      this.ctx.strokeStyle = colors[idx];
      this.ctx.lineWidth = Math.max(1, 2.5 - idx * 0.4);
      this.ctx.beginPath();
      
      for (let i = 0; i < this.gridHeight - 1; i++) {
        for (let j = 0; j < this.gridWidth - 1; j++) {
          const c00 = this.concentration[i]?.[j] || 0;
          const c10 = this.concentration[i]?.[j + 1] || 0;
          const c01 = this.concentration[i + 1]?.[j] || 0;
          const c11 = this.concentration[i + 1]?.[j + 1] || 0;
          
          const cellGradient = (
            this.gradientField[i][j].magnitude +
            this.gradientField[i][j + 1].magnitude +
            this.gradientField[i + 1][j].magnitude +
            this.gradientField[i + 1][j + 1].magnitude
          ) / 4;
          
          const subdivision = this.getSubdivisionLevel(cellGradient, this.contourQuality);
          
          if (subdivision === 0) {
            const intersections = this.findIntersection(
              c00, c01, c10, c11, level,
              j * this.cellWidth, i * this.cellHeight,
              (j + 1) * this.cellWidth, (i + 1) * this.cellHeight
            );
            
            if (intersections.length >= 2) {
              this.ctx.moveTo(intersections[0].x, intersections[0].y);
              this.ctx.lineTo(intersections[1].x, intersections[1].y);
            }
          } else {
            const segments = 1 << subdivision;
            const segmentW = this.cellWidth / segments;
            const segmentH = this.cellHeight / segments;
            
            for (let si = 0; si < segments; si++) {
              for (let sj = 0; sj < segments; sj++) {
                const u0 = sj / segments;
                const u1 = (sj + 1) / segments;
                const v0 = si / segments;
                const v1 = (si + 1) / segments;
                
                const s00 = this.lerp(this.lerp(c00, c10, u0), this.lerp(c01, c11, u0), v0);
                const s10 = this.lerp(this.lerp(c00, c10, u1), this.lerp(c01, c11, u1), v0);
                const s01 = this.lerp(this.lerp(c00, c10, u0), this.lerp(c01, c11, u0), v1);
                const s11 = this.lerp(this.lerp(c00, c10, u1), this.lerp(c01, c11, u1), v1);
                
                const subIntersections = this.findIntersection(
                  s00, s01, s10, s11, level,
                  (j + sj / segments) * this.cellWidth, (i + si / segments) * this.cellHeight,
                  (j + (sj + 1) / segments) * this.cellWidth, (i + (si + 1) / segments) * this.cellHeight
                );
                
                if (subIntersections.length >= 2) {
                  this.ctx.moveTo(subIntersections[0].x, subIntersections[0].y);
                  this.ctx.lineTo(subIntersections[1].x, subIntersections[1].y);
                }
              }
            }
          }
        }
      }
      this.ctx.stroke();
    });
    
    const drawTime = performance.now() - startTime;
    this.contourPerformance.draws++;
    this.contourPerformance.avgTime = (this.contourPerformance.avgTime * (this.contourPerformance.draws - 1) + drawTime) / this.contourPerformance.draws;
  }

  updateInfo(data) {
    document.getElementById('timeStep').textContent = this.timeStep;
    document.getElementById('simTime').textContent = (this.timeStep * 0.1).toFixed(1) + ' 天';
    document.getElementById('maxConc').textContent = (data.maxConc || 0).toFixed(2) + ' mg/L';
    
    const sourceX = Math.floor(this.gridWidth / 4);
    const sourceY = Math.floor(this.gridHeight / 2);
    let maxDist = 0;
    
    for (let i = 0; i < this.gridHeight; i++) {
      for (let j = 0; j < this.gridWidth; j++) {
        if ((this.concentration[i]?.[j] || 0) > 1) {
          const dist = Math.sqrt(Math.pow(j - sourceX, 2) + Math.pow(i - sourceY, 2));
          if (dist > maxDist) maxDist = dist;
        }
      }
    }
    
    document.getElementById('spreadRange').textContent = (maxDist * 1).toFixed(1) + ' m';
    document.getElementById('status').textContent = this.isRunning ? '运行中' : (this.timeStep > 0 ? '暂停' : '停止');
    document.getElementById('status').style.color = this.isRunning ? '#00ff00' : (this.timeStep > 0 ? '#ffaa00' : '#ff6b6b');
  }

  start() {
    if (this.isRunning) return;
    this.isRunning = true;
    
    if (this.worker && this.workerReady) {
      this.worker.postMessage({ type: 'start' });
      const workerStatusEl = document.getElementById('workerStatus');
      workerStatusEl.textContent = '计算中';
      workerStatusEl.style.color = '#00d4ff';
    }
  }

  pause() {
    this.isRunning = false;
    if (this.worker && this.workerReady) {
      this.worker.postMessage({ type: 'pause' });
      const workerStatusEl = document.getElementById('workerStatus');
      workerStatusEl.textContent = '已暂停';
      workerStatusEl.style.color = '#ffaa00';
    }
  }

  reset() {
    this.pause();
    if (this.worker && this.workerReady) {
      this.worker.postMessage({ type: 'reset' });
    }
  }

  async save(forceSave = false) {
    const data = {
      ...this.params,
      name: document.getElementById('simName').value,
      grid_width: this.gridWidth,
      grid_height: this.gridHeight
    };
    
    try {
      if (!this.currentSimulationId) {
        const response = await fetch('/api/simulations', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(data)
        });
        const result = await response.json();
        
        if (result.success) {
          this.currentSimulationId = result.simulationId;
        }
      }
      
      if (this.currentSimulationId) {
        const snapResponse = await fetch(`/api/simulations/${this.currentSimulationId}/snapshots`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            timeStep: this.timeStep,
            concentrationData: this.concentration,
            forceFull: forceSave
          })
        });
        const snapResult = await snapResponse.json();
        
        if (snapResult.success) {
          if (snapResult.saved) {
            const statsResponse = await fetch(`/api/simulations/${this.currentSimulationId}/stats`);
            const statsResult = await statsResponse.json();
            
            if (statsResult.success) {
              const stats = statsResult.stats;
              const sizeKB = Math.round(stats.total_size / 1024);
              const compressionPercent = Math.round((1 - stats.avg_compression_ratio) * 100);
              
              alert(`模拟快照已保存！\n\n快照总数: ${stats.total_snapshots}\n全量快照: ${stats.full_count}\n增量快照: ${stats.delta_count}\n平均压缩率: ${compressionPercent}%\n存储大小: ${sizeKB} KB\n\n全量间隔: ${stats.full_interval}步\n变化阈值: ${stats.delta_threshold} mg/L`);
            } else {
              alert('模拟保存成功！');
            }
            this.loadHistory();
          } else {
            alert('保存间隔限制：最近已保存，请稍后再试。');
          }
        }
      }
    } catch (error) {
      console.error('保存失败:', error);
      alert('保存失败: ' + error.message);
    }
  }

  async loadHistory() {
    try {
      const response = await fetch('/api/simulations');
      const result = await response.json();
      
      if (result.success && result.simulations.length > 0) {
        const historyList = document.getElementById('historyList');
        historyList.innerHTML = result.simulations.map(sim => `
          <div class="history-item" data-id="${sim.id}">
            <div><strong>${sim.name}</strong></div>
            <div style="font-size: 11px; color: #888; margin-top: 3px;">
              浓度: ${sim.source_concentration} mg/L | 流速: ${sim.flow_velocity} m/d
            </div>
          </div>
        `).join('');
        
        historyList.querySelectorAll('.history-item').forEach(item => {
          item.addEventListener('click', () => {
            const id = item.dataset.id;
            this.loadSimulation(id);
          });
        });
      }
    } catch (error) {
      console.error('加载历史失败:', error);
    }
  }

  async loadSimulation(id) {
    try {
      const response = await fetch(`/api/simulations/${id}/snapshots`);
      const result = await response.json();
      
      if (result.success) {
        alert('历史模拟加载成功！');
      }
    } catch (error) {
      console.error('加载模拟失败:', error);
    }
  }

  updateWorkerParams(paramUpdates) {
    if (this.worker && this.workerReady) {
      this.worker.postMessage({
        type: 'updateParams',
        params: paramUpdates
      });
    }
  }

  setContourQuality(level) {
    this.contourQuality = level;
    console.log(`等值线质量设置为: ${level}`);
  }

  bindEvents() {
    document.getElementById('startBtn').addEventListener('click', () => this.start());
    document.getElementById('pauseBtn').addEventListener('click', () => this.pause());
    document.getElementById('resetBtn').addEventListener('click', () => this.reset());
    document.getElementById('saveBtn').addEventListener('click', () => this.save());
    
    const sliders = [
      { id: 'sourceConcentration', param: 'source_concentration', valueId: 'sourceConcentrationValue', suffix: '' },
      { id: 'flowDirection', param: 'flow_direction', valueId: 'flowDirectionValue', suffix: '°' },
      { id: 'flowVelocity', param: 'flow_velocity', valueId: 'flowVelocityValue', suffix: '' }
    ];
    
    sliders.forEach(({ id, param, valueId, suffix }) => {
      const slider = document.getElementById(id);
      slider.addEventListener('input', (e) => {
        const value = parseFloat(e.target.value);
        this.params[param] = value;
        document.getElementById(valueId).textContent = value + suffix;
        this.updateWorkerParams({ [param]: value });
      });
    });
    
    ['dispersionX', 'dispersionY', 'porosity'].forEach(id => {
      const param = id === 'dispersionX' ? 'dispersion_x' : 
                    id === 'dispersionY' ? 'dispersion_y' : 'porosity';
      
      document.getElementById(id).addEventListener('input', (e) => {
        const value = parseFloat(e.target.value);
        this.params[param] = value;
        this.updateWorkerParams({ [param]: value });
      });
    });
    
    const qualitySelect = document.getElementById('contourQuality');
    if (qualitySelect) {
      qualitySelect.addEventListener('change', (e) => {
        this.setContourQuality(e.target.value);
      });
    }
  }

  destroy() {
    this.pause();
    if (this.renderFrameId) {
      cancelAnimationFrame(this.renderFrameId);
    }
    if (this.worker) {
      this.worker.terminate();
      this.worker = null;
    }
  }
}

document.addEventListener('DOMContentLoaded', () => {
  window.simulator = new PollutionSimulator();
});

window.addEventListener('beforeunload', () => {
  if (window.simulator) {
    window.simulator.destroy();
  }
});
