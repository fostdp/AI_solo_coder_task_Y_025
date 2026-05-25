const express = require('express');
const cors = require('cors');
const bodyParser = require('body-parser');
const path = require('path');
const { 
  saveSimulation, 
  saveSnapshot, 
  getSimulations, 
  getSnapshots, 
  getSnapshotStats,
  getSimulationById,
  deleteSimulation,
  FULL_SNAPSHOT_INTERVAL,
  DELTA_THRESHOLD
} = require('./database');
const AdvectionDispersionSolver = require('./simulation');

const app = express();
const PORT = 3002;

app.use(cors());
app.use(bodyParser.json({ limit: '50mb' }));
app.use(express.static(path.join(__dirname, 'public')));

app.get('/', (req, res) => {
  res.sendFile(path.join(__dirname, 'public', 'index.html'));
});

app.post('/api/simulations', async (req, res) => {
  try {
    const simulationId = await saveSimulation(req.body);
    res.json({ success: true, simulationId });
  } catch (error) {
    res.status(500).json({ success: false, error: error.message });
  }
});

app.get('/api/simulations', async (req, res) => {
  try {
    const simulations = await getSimulations();
    res.json({ success: true, simulations });
  } catch (error) {
    res.status(500).json({ success: false, error: error.message });
  }
});

app.get('/api/simulations/:id', async (req, res) => {
  try {
    const simulation = await getSimulationById(req.params.id);
    if (!simulation) {
      res.status(404).json({ success: false, error: 'Simulation not found' });
      return;
    }
    res.json({ success: true, simulation });
  } catch (error) {
    res.status(500).json({ success: false, error: error.message });
  }
});

app.delete('/api/simulations/:id', async (req, res) => {
  try {
    const result = await deleteSimulation(req.params.id);
    res.json({ success: true, ...result });
  } catch (error) {
    res.status(500).json({ success: false, error: error.message });
  }
});

app.get('/api/simulations/:id/snapshots', async (req, res) => {
  try {
    const reconstruct = req.query.reconstruct !== 'false';
    const snapshots = await getSnapshots(req.params.id, reconstruct);
    res.json({ success: true, snapshots });
  } catch (error) {
    res.status(500).json({ success: false, error: error.message });
  }
});

app.get('/api/simulations/:id/stats', async (req, res) => {
  try {
    const stats = await getSnapshotStats(req.params.id);
    res.json({ 
      success: true, 
      stats: {
        ...stats,
        full_interval: FULL_SNAPSHOT_INTERVAL,
        delta_threshold: DELTA_THRESHOLD
      }
    });
  } catch (error) {
    res.status(500).json({ success: false, error: error.message });
  }
});

app.post('/api/simulations/:id/snapshots', async (req, res) => {
  try {
    const { timeStep, concentrationData, forceFull } = req.body;
    const result = await saveSnapshot(req.params.id, timeStep, concentrationData, forceFull || false);
    res.json({ success: true, ...result });
  } catch (error) {
    res.status(500).json({ success: false, error: error.message });
  }
});

app.post('/api/simulate/batch', async (req, res) => {
  try {
    const { params, steps, saveInterval } = req.body;
    const solver = new AdvectionDispersionSolver(params);
    const results = [];
    
    for (let i = 0; i < steps; i++) {
      solver.step();
      if (i % saveInterval === 0) {
        results.push({
          timeStep: solver.timeStep,
          concentration: solver.getConcentrationData(),
          stats: solver.getStats ? solver.getStats() : null
        });
      }
    }
    
    res.json({ success: true, results });
  } catch (error) {
    res.status(500).json({ success: false, error: error.message });
  }
});

app.get('/api/config', (req, res) => {
  res.json({
    success: true,
    config: {
      full_snapshot_interval: FULL_SNAPSHOT_INTERVAL,
      delta_threshold: DELTA_THRESHOLD,
      supported_features: ['delta_compression', 'adaptive_contours', 'web_worker']
    }
  });
});

app.listen(PORT, () => {
  console.log(`服务器运行在 http://localhost:${PORT}`);
  console.log(`全量快照间隔: ${FULL_SNAPSHOT_INTERVAL} 步`);
  console.log(`增量阈值: ${DELTA_THRESHOLD} mg/L`);
});
