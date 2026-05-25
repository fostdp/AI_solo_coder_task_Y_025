const sqlite3 = require('sqlite3').verbose();
const path = require('path');

const dbPath = path.join(__dirname, 'simulation.db');
const db = new sqlite3.Database(dbPath);

const FULL_SNAPSHOT_INTERVAL = 50;
const DELTA_THRESHOLD = 0.05;

db.serialize(() => {
  db.run(`CREATE TABLE IF NOT EXISTS simulations (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT,
    source_concentration REAL,
    flow_direction REAL,
    flow_velocity REAL,
    dispersion_x REAL,
    dispersion_y REAL,
    porosity REAL,
    grid_width INTEGER DEFAULT 100,
    grid_height INTEGER DEFAULT 50,
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP
  )`);

  db.run(`CREATE TABLE IF NOT EXISTS concentration_snapshots (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    simulation_id INTEGER,
    time_step INTEGER,
    concentration_data TEXT,
    snapshot_type TEXT DEFAULT 'delta',
    changed_cells INTEGER DEFAULT 0,
    compression_ratio REAL DEFAULT 0,
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (simulation_id) REFERENCES simulations(id)
  )`);

  db.run(`CREATE INDEX IF NOT EXISTS idx_snapshots_sim_time ON concentration_snapshots(simulation_id, time_step)`);
  db.run(`CREATE INDEX IF NOT EXISTS idx_snapshots_type ON concentration_snapshots(snapshot_type)`);
});

function saveSimulation(params) {
  return new Promise((resolve, reject) => {
    const { name, source_concentration, flow_direction, flow_velocity, dispersion_x, dispersion_y, porosity, grid_width, grid_height } = params;
    db.run(
      `INSERT INTO simulations (name, source_concentration, flow_direction, flow_velocity, dispersion_x, dispersion_y, porosity, grid_width, grid_height) 
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [name, source_concentration, flow_direction, flow_velocity, dispersion_x, dispersion_y, porosity, grid_width || 100, grid_height || 50],
      function(err) {
        if (err) reject(err);
        else resolve(this.lastID);
      }
    );
  });
}

function getLastFullSnapshot(simulationId) {
  return new Promise((resolve, reject) => {
    db.get(
      `SELECT * FROM concentration_snapshots 
       WHERE simulation_id = ? AND snapshot_type = 'full'
       ORDER BY time_step DESC LIMIT 1`,
      [simulationId],
      (err, row) => {
        if (err) reject(err);
        else resolve(row);
      }
    );
  });
}

function computeDeltaSnapshot(currentData, previousData, threshold = DELTA_THRESHOLD) {
  const changes = [];
  const height = currentData.length;
  const width = currentData[0]?.length || 0;
  
  for (let i = 0; i < height; i++) {
    for (let j = 0; j < width; j++) {
      const curr = currentData[i][j];
      const prev = previousData[i]?.[j] || 0;
      const diff = Math.abs(curr - prev);
      
      if (diff > threshold) {
        changes.push({
          i,
          j,
          v: Math.round(curr * 1000) / 1000
        });
      }
    }
  }
  
  return {
    type: 'delta',
    changes,
    size: [height, width],
    totalCells: height * width,
    changedCells: changes.length
  };
}

function reconstructFullData(deltaSnapshot, previousFullData) {
  if (deltaSnapshot.snapshot_type === 'full') {
    return typeof deltaSnapshot.concentration_data === 'string' 
      ? JSON.parse(deltaSnapshot.concentration_data) 
      : deltaSnapshot.concentration_data;
  }
  
  const delta = typeof deltaSnapshot.concentration_data === 'string'
    ? JSON.parse(deltaSnapshot.concentration_data)
    : deltaSnapshot.concentration_data;
  
  const result = previousFullData ? JSON.parse(JSON.stringify(previousFullData)) : 
                 Array(delta.size[0]).fill(null).map(() => Array(delta.size[1]).fill(0));
  
  for (const change of delta.changes) {
    if (result[change.i]) {
      result[change.i][change.j] = change.v;
    }
  }
  
  return result;
}

async function saveSnapshot(simulationId, timeStep, concentrationData, forceFull = false) {
  return new Promise(async (resolve, reject) => {
    try {
      const lastFull = await getLastFullSnapshot(simulationId);
      const isFullSnapshot = forceFull || !lastFull || (timeStep - lastFull.time_step) >= FULL_SNAPSHOT_INTERVAL;
      
      let snapshotData;
      let snapshotType;
      let changedCells = 0;
      let compressionRatio = 0;
      
      if (isFullSnapshot) {
        snapshotData = concentrationData;
        snapshotType = 'full';
        changedCells = concentrationData.length * concentrationData[0].length;
        compressionRatio = 1;
      } else {
        const prevFullData = typeof lastFull.concentration_data === 'string'
          ? JSON.parse(lastFull.concentration_data)
          : lastFull.concentration_data;
        
        const delta = computeDeltaSnapshot(concentrationData, prevFullData);
        snapshotData = delta;
        snapshotType = 'delta';
        changedCells = delta.changedCells;
        compressionRatio = delta.changedCells / (delta.totalCells || 1);
      }
      
      const jsonString = JSON.stringify(snapshotData);
      
      db.run(
        `INSERT INTO concentration_snapshots 
         (simulation_id, time_step, concentration_data, snapshot_type, changed_cells, compression_ratio) 
         VALUES (?, ?, ?, ?, ?, ?)`,
        [simulationId, timeStep, jsonString, snapshotType, changedCells, compressionRatio],
        function(err) {
          if (err) reject(err);
          else {
            resolve({
              id: this.lastID,
              saved: true,
              snapshotType,
              changedCells,
              compressionRatio: Math.round(compressionRatio * 1000) / 1000,
              sizeKB: Math.round(Buffer.byteLength(jsonString) / 1024 * 10) / 10
            });
          }
        }
      );
    } catch (error) {
      reject(error);
    }
  });
}

function getSnapshots(simulationId, reconstruct = true) {
  return new Promise((resolve, reject) => {
    db.all(
      `SELECT * FROM concentration_snapshots WHERE simulation_id = ? ORDER BY time_step`,
      [simulationId],
      (err, rows) => {
        if (err) {
          reject(err);
          return;
        }
        
        if (!reconstruct) {
          resolve(rows.map(row => ({
            ...row,
            concentration_data: JSON.parse(row.concentration_data)
          })));
          return;
        }
        
        const result = [];
        let currentFullData = null;
        
        for (const row of rows) {
          const parsedData = JSON.parse(row.concentration_data);
          const rowWithData = { ...row, concentration_data: parsedData };
          
          if (row.snapshot_type === 'full') {
            currentFullData = parsedData;
            result.push({
              ...rowWithData,
              reconstructed: false
            });
          } else {
            const reconstructed = reconstructFullData(rowWithData, currentFullData);
            currentFullData = reconstructed;
            result.push({
              ...row,
              concentration_data: reconstructed,
              reconstructed: true
            });
          }
        }
        
        resolve(result);
      }
    );
  });
}

function getSnapshotStats(simulationId) {
  return new Promise((resolve, reject) => {
    db.get(
      `SELECT 
        COUNT(*) as total_snapshots,
        SUM(CASE WHEN snapshot_type = 'full' THEN 1 ELSE 0 END) as full_count,
        SUM(CASE WHEN snapshot_type = 'delta' THEN 1 ELSE 0 END) as delta_count,
        SUM(LENGTH(concentration_data)) as total_size,
        AVG(compression_ratio) as avg_compression_ratio,
        MIN(time_step) as first_step,
        MAX(time_step) as last_step
       FROM concentration_snapshots WHERE simulation_id = ?`,
      [simulationId],
      (err, row) => {
        if (err) reject(err);
        else resolve({
          ...row,
          full_interval: FULL_SNAPSHOT_INTERVAL,
          delta_threshold: DELTA_THRESHOLD
        });
      }
    );
  });
}

function getSimulationById(simulationId) {
  return new Promise((resolve, reject) => {
    db.get(
      `SELECT * FROM simulations WHERE id = ?`,
      [simulationId],
      (err, row) => {
        if (err) reject(err);
        else resolve(row);
      }
    );
  });
}

function deleteSimulation(simulationId) {
  return new Promise((resolve, reject) => {
    db.serialize(() => {
      db.run(`DELETE FROM concentration_snapshots WHERE simulation_id = ?`, [simulationId]);
      db.run(`DELETE FROM simulations WHERE id = ?`, [simulationId], function(err) {
        if (err) reject(err);
        else resolve({ deleted: this.changes });
      });
    });
  });
}

module.exports = {
  saveSimulation,
  saveSnapshot,
  getSnapshots,
  getSnapshotStats,
  getSimulationById,
  deleteSimulation,
  getLastFullSnapshot,
  FULL_SNAPSHOT_INTERVAL,
  DELTA_THRESHOLD
};
