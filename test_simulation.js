const AdvectionDispersionSolver = require('./simulation');
const { saveSimulation, saveSnapshot, getSnapshots } = require('./database');
const fs = require('fs');

console.log('='.repeat(70));
console.log('🌊 地下水污染物扩散模拟 - 综合测试套件');
console.log('='.repeat(70));
console.log('');

async function runTests() {
    await testDispersionAnisotropy();
    await testVelocityEffect();
    await testLowPermeabilityLayer();
    await testSnapshotGridAccuracy();
    console.log('\n' + '='.repeat(70));
    console.log('✅ 所有测试完成！');
    console.log('='.repeat(70));
}

async function testDispersionAnisotropy() {
    console.log('📋 测试1：纵向与横向弥散度对比验证');
    console.log('-'.repeat(70));
    
    const baseParams = {
        gridWidth: 100,
        gridHeight: 50,
        dx: 1,
        dy: 1,
        dt: 0.1,
        flow_direction: 0,
        flow_velocity: 1,
        porosity: 0.3,
        source_concentration: 100,
        sourceX: 25,
        sourceY: 25
    };
    
    const testCases = [
        { name: 'Dₓ = Dᵧ = 1.0 (各向同性)', dispersion_x: 1.0, dispersion_y: 1.0 },
        { name: 'Dₓ = 2.0, Dᵧ = 0.5 (纵向:横向 = 4:1)', dispersion_x: 2.0, dispersion_y: 0.5 },
        { name: 'Dₓ = 5.0, Dᵧ = 0.5 (纵向:横向 = 10:1)', dispersion_x: 5.0, dispersion_y: 0.5 }
    ];
    
    const results = [];
    
    for (const tc of testCases) {
        console.log(`\n  🧪 ${tc.name}`);
        const solver = new AdvectionDispersionSolver({ ...baseParams, ...tc });
        
        for (let i = 0; i < 200; i++) {
            solver.step();
        }
        
        const conc = solver.concentration;
        let maxX = 0, maxY = 0;
        let sumX = 0, sumY = 0, count = 0;
        
        for (let i = 0; i < solver.gridHeight; i++) {
            for (let j = 0; j < solver.gridWidth; j++) {
                if (conc[i][j] > 1) {
                    const dx = j - solver.sourceX;
                    const dy = i - solver.sourceY;
                    
                    if (Math.abs(dx) > maxX) maxX = Math.abs(dx);
                    if (Math.abs(dy) > maxY) maxY = Math.abs(dy);
                    
                    sumX += dx * dx;
                    sumY += dy * dy;
                    count++;
                }
            }
        }
        
        const stdX = Math.sqrt(sumX / count);
        const stdY = Math.sqrt(sumY / count);
        const ratio = stdX / stdY;
        
        results.push({ name: tc.name, maxX, maxY, stdX, stdY, ratio });
        
        console.log(`     最大纵向扩散距离: ${maxX.toFixed(1)} m`);
        console.log(`     最大横向扩散距离: ${maxY.toFixed(1)} m`);
        console.log(`     纵向标准差(σₓ): ${stdX.toFixed(2)} m`);
        console.log(`     横向标准差(σᵧ): ${stdY.toFixed(2)} m`);
        console.log(`     纵横比(σₓ/σᵧ): ${ratio.toFixed(3)}`);
    }
    
    console.log('\n  📊 测试结论:');
    const expectedRatio = testCases[2].dispersion_x / testCases[2].dispersion_y;
    const actualRatio = results[2].ratio;
    const pass = actualRatio > 2;
    
    console.log(`     理论纵横比: ${expectedRatio.toFixed(1)}`);
    console.log(`     实际纵横比: ${actualRatio.toFixed(2)}`);
    console.log(`     测试结果: ${pass ? '✅ 通过 - 纵向弥散显著大于横向' : '❌ 失败'}`);
    
    return results;
}

async function testVelocityEffect() {
    console.log('\n\n📋 测试2：地下水流速对羽流迁移距离的影响');
    console.log('-'.repeat(70));
    
    const baseParams = {
        gridWidth: 150,
        gridHeight: 50,
        dx: 1,
        dy: 1,
        dt: 0.1,
        dispersion_x: 2,
        dispersion_y: 0.5,
        flow_direction: 0,
        porosity: 0.3,
        source_concentration: 100,
        sourceX: 25,
        sourceY: 25
    };
    
    const velocities = [0.5, 1.0, 2.0, 4.0];
    const results = [];
    const timeSteps = 300;
    
    for (const v of velocities) {
        console.log(`\n  🧪 流速 v = ${v} m/d`);
        const solver = new AdvectionDispersionSolver({ ...baseParams, flow_velocity: v });
        
        for (let i = 0; i < timeSteps; i++) {
            solver.step();
        }
        
        const conc = solver.concentration;
        let maxDist = 0;
        let centroidX = 0;
        let totalMass = 0;
        
        for (let i = 0; i < solver.gridHeight; i++) {
            for (let j = 0; j < solver.gridWidth; j++) {
                if (conc[i][j] > 0.1) {
                    const dist = j - solver.sourceX;
                    if (dist > maxDist) maxDist = dist;
                    
                    centroidX += conc[i][j] * j;
                    totalMass += conc[i][j];
                }
            }
        }
        
        centroidX = centroidX / totalMass - solver.sourceX;
        
        const simTime = timeSteps * 0.1;
        const expectedDist = v * simTime;
        const actualDist = centroidX;
        const error = Math.abs(expectedDist - actualDist) / expectedDist * 100;
        
        results.push({ 
            velocity: v, 
            maxDist, 
            centroidX, 
            expectedDist,
            error
        });
        
        console.log(`     模拟时间: ${simTime.toFixed(1)} 天`);
        console.log(`     羽流前沿距离: ${maxDist.toFixed(1)} m`);
        console.log(`     羽流质心距离: ${centroidX.toFixed(2)} m`);
        console.log(`     理论对流距离: ${expectedDist.toFixed(2)} m`);
        console.log(`     相对误差: ${error.toFixed(2)}%`);
    }
    
    console.log('\n  📊 测试结论:');
    const linearity = results[3].centroidX / results[1].centroidX;
    const expectedLinearity = velocities[3] / velocities[1];
    const pass = Math.abs(linearity - expectedLinearity) / expectedLinearity < 0.2;
    
    console.log(`     4倍流速下质心距离比: ${linearity.toFixed(2)} (理论值: ${expectedLinearity.toFixed(1)})`);
    console.log(`     速度线性关系: ${pass ? '✅ 良好' : '⚠️ 需关注'}`);
    
    return results;
}

async function testLowPermeabilityLayer() {
    console.log('\n\n📋 测试3：低渗透层对污染物迁移的阻滞效果');
    console.log('-'.repeat(70));
    
    class LayeredSolver extends AdvectionDispersionSolver {
        constructor(params) {
            super(params);
            this.layerY = params.layerY || 30;
            this.layerThickness = params.layerThickness || 5;
            this.permeabilityRatio = params.permeabilityRatio || 0.1;
        }
        
        step() {
            const newConc = this.createGrid();
            const dt = 0.1;
            const dx = 1;
            const dy = 1;
            const Dx = this.Dx;
            const Dy = this.Dy;
            
            const theta = this.theta;
            const baseVx = this.v * Math.cos(theta);
            const baseVy = this.v * Math.sin(theta);
            
            for (let i = 1; i < this.gridHeight - 1; i++) {
                for (let j = 1; j < this.gridWidth - 1; j++) {
                    const inLowPermLayer = i >= this.layerY && i < this.layerY + this.layerThickness;
                    const k = inLowPermLayer ? this.permeabilityRatio : 1.0;
                    
                    const vx = baseVx * k;
                    const vy = baseVy * k;
                    
                    const c = this.concentration[i][j];
                    const cLeft = this.concentration[i][j - 1];
                    const cRight = this.concentration[i][j + 1];
                    const cUp = this.concentration[i - 1][j];
                    const cDown = this.concentration[i + 1][j];
                    
                    const d2cdx2 = (cRight - 2 * c + cLeft) / (dx * dx);
                    const d2cdy2 = (cDown - 2 * c + cUp) / (dy * dy);
                    const dcdx = (cRight - cLeft) / (2 * dx);
                    const dcdy = (cDown - cUp) / (2 * dy);
                    
                    const dispersion = Dx * d2cdx2 + Dy * d2cdy2;
                    const advection = -(vx * dcdx + vy * dcdy);
                    
                    newConc[i][j] = c + dt * (dispersion + advection);
                    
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
    }
    
    const baseParams = {
        gridWidth: 120,
        gridHeight: 60,
        dx: 1,
        dy: 1,
        dt: 0.1,
        dispersion_x: 2,
        dispersion_y: 0.5,
        flow_direction: 0,
        flow_velocity: 2,
        porosity: 0.3,
        source_concentration: 100,
        sourceX: 20,
        sourceY: 30,
        layerY: 35,
        layerThickness: 8
    };
    
    const testCases = [
        { name: '无低渗透层 (均匀介质)', permeabilityRatio: 1.0 },
        { name: '低渗透层 K=0.1', permeabilityRatio: 0.1 },
        { name: '极低渗透层 K=0.01', permeabilityRatio: 0.01 }
    ];
    
    const results = [];
    const timeSteps = 400;
    
    for (const tc of testCases) {
        console.log(`\n  🧪 ${tc.name}`);
        const solver = new LayeredSolver({ ...baseParams, ...tc });
        
        for (let i = 0; i < timeSteps; i++) {
            solver.step();
        }
        
        const conc = solver.concentration;
        
        let aboveLayer = 0, belowLayer = 0;
        let aboveLayerMax = 0, belowLayerMax = 0;
        
        for (let j = 0; j < solver.gridWidth; j++) {
            let aboveConc = 0, belowConc = 0;
            
            for (let i = 0; i < baseParams.layerY; i++) {
                if (conc[i][j] > aboveConc) aboveConc = conc[i][j];
            }
            for (let i = baseParams.layerY + baseParams.layerThickness; i < solver.gridHeight; i++) {
                if (conc[i][j] > belowConc) belowConc = conc[i][j];
            }
            
            if (aboveConc > 1) aboveLayer++;
            if (belowConc > 1) belowLayer++;
            if (aboveConc > 1 && aboveLayerMax === 0) aboveLayerMax = j - solver.sourceX;
            if (belowConc > 1 && belowLayerMax === 0) belowLayerMax = j - solver.sourceX;
        }
        
        results.push({
            name: tc.name,
            permeabilityRatio: tc.permeabilityRatio,
            aboveLayer,
            belowLayer,
            aboveLayerMax,
            belowLayerMax
        });
        
        console.log(`     低渗透层纵向位置: y=${baseParams.layerY} ~ ${baseParams.layerY + baseParams.layerThickness}`);
        console.log(`     层上羽流最大扩散: ${aboveLayerMax.toFixed(1)} m`);
        console.log(`     层下羽流最大扩散: ${belowLayerMax.toFixed(1)} m`);
        console.log(`     层上污染网格数: ${aboveLayer}`);
        console.log(`     层下污染网格数: ${belowLayer}`);
    }
    
    console.log('\n  📊 测试结论:');
    const ref = results[0];
    const lowPerm = results[1];
    const blockRatio = (ref.belowLayer - lowPerm.belowLayer) / ref.belowLayer * 100;
    const pass = blockRatio > 30;
    
    console.log(`     相对阻滞率: ${blockRatio.toFixed(1)}%`);
    console.log(`     阻滞效果: ${pass ? '✅ 显著' : '⚠️ 不明显'}`);
    
    return results;
}

async function testSnapshotGridAccuracy() {
    console.log('\n\n📋 测试4：后端浓度场快照存储的网格精度');
    console.log('-'.repeat(70));
    
    const params = {
        name: '精度测试模拟',
        gridWidth: 100,
        gridHeight: 50,
        dispersion_x: 2,
        dispersion_y: 0.5,
        flow_direction: 0,
        flow_velocity: 1,
        porosity: 0.3,
        source_concentration: 100
    };
    
    console.log('  💾 保存模拟参数到数据库...');
    const simId = await saveSimulation(params);
    console.log(`     模拟ID: ${simId}`);
    
    const solver = new AdvectionDispersionSolver(params);
    const savedSnapshots = [];
    
    console.log('\n  📸 生成并保存浓度场快照...');
    for (let t = 0; t < 10; t++) {
        for (let i = 0; i < 20; i++) {
            solver.step();
        }
        
        const concData = solver.getConcentrationData();
        await saveSnapshot(simId, t + 1, concData);
        savedSnapshots.push({ timeStep: t + 1, data: concData });
        
        const maxConc = Math.max(...concData.flat());
        console.log(`     时间步 ${t + 1}: 最大浓度 = ${maxConc.toFixed(2)} mg/L`);
    }
    
    console.log('\n  🔍 从数据库读取快照并验证精度...');
    const loadedSnapshots = await getSnapshots(simId);
    
    let totalError = 0;
    let totalCount = 0;
    let maxError = 0;
    let maxErrorLocation = null;
    
    for (let s = 0; s < savedSnapshots.length; s++) {
        const saved = savedSnapshots[s].data;
        const loaded = loadedSnapshots[s].concentration_data;
        
        for (let i = 0; i < params.gridHeight; i++) {
            for (let j = 0; j < params.gridWidth; j++) {
                const sVal = saved[i][j];
                const lVal = loaded[i][j];
                const error = Math.abs(sVal - lVal);
                
                totalError += error;
                totalCount++;
                
                if (error > maxError) {
                    maxError = error;
                    maxErrorLocation = `快照${s+1}, (${j},${i})`;
                }
            }
        }
    }
    
    const meanError = totalError / totalCount;
    const relativeError = meanError / params.source_concentration * 100;
    
    console.log(`\n     网格总数: ${params.gridWidth} x ${params.gridHeight} = ${params.gridWidth * params.gridHeight}`);
    console.log(`     快照数量: ${savedSnapshots.length}`);
    console.log(`     平均绝对误差: ${meanError.toExponential(4)} mg/L`);
    console.log(`     最大绝对误差: ${maxError.toExponential(4)} mg/L @ ${maxErrorLocation}`);
    console.log(`     相对误差: ${relativeError.toExponential(2)}%`);
    
    const pass = maxError < 1e-9;
    console.log(`\n  📊 测试结论:`);
    console.log(`     网格精度: ${pass ? '✅ 完全精确 (浮点级精度)' : '⚠️ 存在精度损失'}`);
    
    return { meanError, maxError, relativeError, pass };
}

runTests().catch(console.error);
