class AdvectionDispersionSolver {
  constructor(params) {
    this.params = { ...params };
    this.gridWidth = params.gridWidth || 100;
    this.gridHeight = params.gridHeight || 50;
    this.dx = params.dx || 1;
    this.dy = params.dy || 1;
    this.dt = params.dt || 0.1;
    this.Dx = params.dispersion_x || 1;
    this.Dy = params.dispersion_y || 0.5;
    this.v = params.flow_velocity || 1;
    this.theta = params.flow_direction * Math.PI / 180;
    this.porosity = params.porosity || 0.3;
    this.sourceX = params.sourceX || Math.floor(this.gridWidth / 4);
    this.sourceY = params.sourceY || Math.floor(this.gridHeight / 2);
    this.sourceConcentration = params.source_concentration || 100;
    
    this.concentration = this.createGrid();
    this.initialize();
    this.isRunning = false;
    this.timeStep = 0;
  }

  createGrid() {
    const grid = [];
    for (let i = 0; i < this.gridHeight; i++) {
      grid[i] = new Float64Array(this.gridWidth);
    }
    return grid;
  }

  initialize() {
    for (let i = 0; i < this.gridHeight; i++) {
      for (let j = 0; j < this.gridWidth; j++) {
        this.concentration[i][j] = 0;
      }
    }
    this.concentration[this.sourceY][this.sourceX] = this.sourceConcentration;
    this.timeStep = 0;
  }

  updateParams(newParams) {
    Object.assign(this.params, newParams);
    if (newParams.dispersion_x !== undefined) this.Dx = newParams.dispersion_x;
    if (newParams.dispersion_y !== undefined) this.Dy = newParams.dispersion_y;
    if (newParams.flow_velocity !== undefined) this.v = newParams.flow_velocity;
    if (newParams.flow_direction !== undefined) {
      this.theta = newParams.flow_direction * Math.PI / 180;
    }
    if (newParams.source_concentration !== undefined) {
      this.sourceConcentration = newParams.source_concentration;
    }
  }

  step() {
    const newConc = this.createGrid();
    
    const v = this.params.flow_velocity !== undefined ? this.params.flow_velocity : this.v;
    const flowDir = this.params.flow_direction !== undefined ? this.params.flow_direction : (this.theta * 180 / Math.PI);
    const Dx = this.params.dispersion_x !== undefined ? this.params.dispersion_x : this.Dx;
    const Dy = this.params.dispersion_y !== undefined ? this.params.dispersion_y : this.Dy;
    
    const theta = flowDir * Math.PI / 180;
    const vx = v * Math.cos(theta);
    const vy = v * Math.sin(theta);
    
    for (let i = 1; i < this.gridHeight - 1; i++) {
      for (let j = 1; j < this.gridWidth - 1; j++) {
        const c = this.concentration[i][j];
        const cLeft = this.concentration[i][j - 1];
        const cRight = this.concentration[i][j + 1];
        const cUp = this.concentration[i - 1][j];
        const cDown = this.concentration[i + 1][j];
        
        const d2cdx2 = (cRight - 2 * c + cLeft) / (this.dx * this.dx);
        const d2cdy2 = (cDown - 2 * c + cUp) / (this.dy * this.dy);
        const dcdx = (cRight - cLeft) / (2 * this.dx);
        const dcdy = (cDown - cUp) / (2 * this.dy);
        
        const dispersion = Dx * d2cdx2 + Dy * d2cdy2;
        const advection = -(vx * dcdx + vy * dcdy);
        
        newConc[i][j] = c + this.dt * (dispersion + advection);
        
        if (newConc[i][j] < 0) newConc[i][j] = 0;
      }
    }
    
    newConc[this.sourceY][this.sourceX] = this.sourceConcentration;
    
    for (let i = 0; i < this.gridHeight; i++) {
      newConc[i][0] = newConc[i][1];
      newConc[i][this.gridWidth - 1] = newConc[i][this.gridWidth - 2];
    }
    for (let j = 0; j < this.gridWidth; j++) {
      newConc[0][j] = newConc[1][j];
      newConc[this.gridHeight - 1][j] = newConc[this.gridHeight - 2][j];
    }
    
    this.concentration = newConc;
    this.timeStep++;
    
    return this.timeStep;
  }

  getConcentrationData() {
    const data = [];
    for (let i = 0; i < this.gridHeight; i++) {
      data[i] = Array.from(this.concentration[i]);
    }
    return data;
  }

  getStats() {
    let maxConc = 0;
    let centroidX = 0;
    let centroidY = 0;
    let totalMass = 0;
    
    for (let i = 0; i < this.gridHeight; i++) {
      for (let j = 0; j < this.gridWidth; j++) {
        const c = this.concentration[i][j];
        if (c > maxConc) maxConc = c;
        if (c > 0.1) {
          centroidX += c * j;
          centroidY += c * i;
          totalMass += c;
        }
      }
    }
    
    if (totalMass > 0) {
      centroidX /= totalMass;
      centroidY /= totalMass;
    }
    
    return {
      timeStep: this.timeStep,
      maxConc,
      centroidX,
      centroidY,
      totalMass
    };
  }
}

let solver = null;
let animationFrameId = null;
let targetFps = 30;
let frameInterval = 1000 / targetFps;
let lastFrameTime = 0;

function startSimulation() {
  if (!solver || solver.isRunning) return;
  solver.isRunning = true;
  
  const loop = (timestamp) => {
    if (!solver || !solver.isRunning) return;
    
    if (timestamp - lastFrameTime >= frameInterval) {
      solver.step();
      lastFrameTime = timestamp;
      
      const stats = solver.getStats();
      self.postMessage({
        type: 'update',
        timeStep: stats.timeStep,
        maxConc: stats.maxConc,
        centroidX: stats.centroidX,
        centroidY: stats.centroidY,
        totalMass: stats.totalMass,
        concentration: solver.getConcentrationData()
      });
    }
    
    animationFrameId = requestAnimationFrame(loop);
  };
  
  animationFrameId = requestAnimationFrame(loop);
}

function pauseSimulation() {
  if (solver) {
    solver.isRunning = false;
  }
  if (animationFrameId) {
    cancelAnimationFrame(animationFrameId);
    animationFrameId = null;
  }
}

function resetSimulation() {
  pauseSimulation();
  if (solver) {
    solver.initialize();
    self.postMessage({
      type: 'reset',
      concentration: solver.getConcentrationData()
    });
  }
}

function stepSimulation(steps = 1) {
  if (!solver) return;
  for (let i = 0; i < steps; i++) {
    solver.step();
  }
  const stats = solver.getStats();
  self.postMessage({
    type: 'update',
    timeStep: stats.timeStep,
    maxConc: stats.maxConc,
    centroidX: stats.centroidX,
    centroidY: stats.centroidY,
    totalMass: stats.totalMass,
    concentration: solver.getConcentrationData()
  });
}

function updateParams(params) {
  if (solver) {
    solver.updateParams(params);
  }
}

self.onmessage = function(e) {
  switch (e.data.type) {
    case 'init':
      solver = new AdvectionDispersionSolver(e.data.params);
      self.postMessage({
        type: 'initialized',
        concentration: solver.getConcentrationData()
      });
      break;
    case 'start':
      startSimulation();
      break;
    case 'pause':
      pauseSimulation();
      break;
    case 'reset':
      resetSimulation();
      break;
    case 'step':
      stepSimulation(e.data.steps);
      break;
    case 'updateParams':
      updateParams(e.data.params);
      break;
    case 'setFps':
      targetFps = e.data.fps || 30;
      frameInterval = 1000 / targetFps;
      break;
  }
};

self.addEventListener('error', function(error) {
  self.postMessage({
    type: 'error',
    message: error.message,
    filename: error.filename,
    lineno: error.lineno
  });
});
