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
    
    return this.getConcentrationData();
  }

  getConcentrationData() {
    const data = [];
    for (let i = 0; i < this.gridHeight; i++) {
      data[i] = Array.from(this.concentration[i]);
    }
    return data;
  }
}

module.exports = AdvectionDispersionSolver;
