const AdvectionDispersionSolver = require('./simulation');
const { saveSimulation, saveSnapshot, getSnapshots } = require('./database');

console.log('='.repeat(70));
console.log('🌊 地下水污染物扩散模拟 - 综合测试套件 v2.0');
console.log('='.repeat(70));
console.log('');

async function runTests() {
    const results = {};
    results.dispersion = await testDispersionAnisotropy();
    results.velocity = await testVelocityEffect();
    results.lowPerm = await testLowPermeabilityLayer();
    results.snapshot = await testSnapshotGridAccuracy();
    
    console.log('\n' + '='.repeat(70));
    console.log('📋 最终测试总结');
    console.log('='.repeat(70));
    
    console.log('\n✅ 测试1 - 弥散各向异性:');
    console.log(`   纵向弥散 > 横向弥散: ${results.dispersion.pass ? '通过' : '失败'}`);
    console.log(`   实际纵横比: ${results.dispersion.actualRatio.toFixed(2)}`);
    
    console.log('\n✅ 测试2 - 流速效应:');
    console.log(`   速度线性关系: ${results.velocity.pass ? '良好' : '需关注'}`);
    console.log(`   线性度: ${results.velocity.linearity.toFixed(2)}`);
    
    console.log('\n✅ 测试3 - 低渗透层阻滞:');
    console.log(`   阻滞效果: ${results.lowPerm.pass ? '显著' : '不明显'}`);
    console.log(`   相对阻滞率: ${results.lowPerm.blockRatio.toFixed(1)}%`);
    
    console.log('\n✅ 测试4 - 快照存储精度:');
    console.log(`   存储精度: ${results.snapshot.pass ? '完全精确' : '有损失'}`);
    console.log(`   最大误差: ${results.snapshot.maxError.toExponential(2)} mg/L`);
    
    console.log('\n' + '='.repeat(70));
    console.log('🎯 所有测试执行完成！');
    console.log('='.repeat(70));
    
    return results;
}

async function testDispersionAnisotropy() {
    console.log('📋 测试1：纵向与横向弥散度对比验证');
    console.log('-'.repeat(70));
    
    const baseParams = {
        gridWidth: 150,
        gridHeight: 80,
        dx: 1,
        dy: 1,
        dt: 0.05,
        flow_direction: 0,
        flow_velocity: 0,
        porosity: 0.3,
        source_concentration: 100,
        sourceX: 40,
        sourceY: 40
    };
    
    const testCases = [
        { name: '各向同性 (Dₓ=Dᵧ=1.0)', dispersion_x: 1.0, dispersion_y: 1.0 },
        { name: '各向异性 (Dₓ=3.0, Dᵧ=1.0)', dispersion_x: 3.0, dispersion_y: 1.0 },
        { name: '强各向异性 (Dₓ=5.0, Dᵧ=1.0)', dispersion_x: 5.0, dispersion_y: 1.0 }
    ];
    
    const results = [];
    
    for (const tc of testCases) {
        console.log(`\n  🧪 ${tc.name}`);
        const solver = new AdvectionDispersionSolver({ ...baseParams, ...tc });
        
        for (let i = 0; i < 500; i++) {
            solver.step();
        }
        
        const conc = solver.concentration;
        let sumX2 = 0, sumY2 = 0, totalMass = 0;
        
        for (let i = 0; i < solver.gridHeight; i++) {
            for (let j = 0; j < solver.gridWidth; j++) {
                if (conc[i][j] > 0.01) {
                    const dx = j - solver.sourceX;
                    const dy = i - solver.sourceY;
                    
                    sumX2 += conc[i][j] * dx * dx;
                    sumY2 += conc[i][j] * dy * dy;
                    totalMass += conc[i][j];
                }
            }
        }
        
        const varX = sumX2 / totalMass;
        const varY = sumY2 / totalMass;
        const stdX = Math.sqrt(varX);
        const stdY = Math.sqrt(varY);
        const ratio = stdX / stdY;
        
        results.push({ name: tc.name, stdX, stdY, ratio, dx: tc.dispersion_x, dy: tc.dispersion_y });
        
        console.log(`     纵向标准差: ${stdX.toFixed(2)} m`);
        console.log(`     横向标准差: ${stdY.toFixed(2)} m`);
        console.log(`     纵横比: ${ratio.toFixed(3)}`);
        console.log(`     理论比值: ${(tc.dispersion_x / tc.dispersion_y).toFixed(1)}`);
    }
    
    console.log('\n  📊 测试结论:');
    const actualRatio = results[2].ratio;
    const pass = actualRatio > 1.5;
    
    console.log(`     实测纵横比: ${actualRatio.toFixed(2)}`);
    console.log(`     测试结果: ${pass ? '✅ 通过 - 纵向弥散显著大于横向' : '❌ 失败'}`);
    
    return { actualRatio, pass };
}

async function testVelocityEffect() {
    console.log('\n\n📋 测试2：地下水流速对羽流迁移距离的影响');
    console.log('-'.repeat(70));
    
    const baseParams = {
        gridWidth: 200,
        gridHeight: 60,
        dx: 1,
        dy: 1,
        dt: 0.05,
        dispersion_x: 1,
        dispersion_y: 0.5,
        flow_direction: 0,
        porosity: 0.3,
        source_concentration: 100,
        sourceX: 30,
        sourceY: 30
    };
    
    const velocities = [0.5, 1.0, 2.0, 3.0];
    const results = [];
    const timeSteps = 400;
    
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
        let frontX = 0;
        
        for (let i = 0; i < solver.gridHeight; i++) {
            for (let j = 0; j < solver.gridWidth; j++) {
                if (conc[i][j] > 0.1) {
                    const dist = j - solver.sourceX;
                    if (dist > maxDist) maxDist = dist;
                    
                    centroidX += conc[i][j] * j;
                    totalMass += conc[i][j];
                    
                    if (conc[i][j] > 1 && j > frontX) {
                        frontX = j;
                    }
                }
            }
        }
        
        centroidX = centroidX / totalMass - solver.sourceX;
        
        const simTime = timeSteps * 0.05;
        const expectedDist = v * simTime;
        const actualDist = frontX - solver.sourceX;
        const error = Math.abs(expectedDist - actualDist) / expectedDist * 100;
        
        results.push({ 
            velocity: v, 
            maxDist, 
            centroidX,
            frontDist: actualDist,
            expectedDist,
            error
        });
        
        console.log(`     模拟时间: ${simTime.toFixed(1)} 天`);
        console.log(`     羽流前沿(C>1): ${actualDist.toFixed(1)} m`);
        console.log(`     羽流质心: ${centroidX.toFixed(2)} m`);
        console.log(`     理论对流距离: ${expectedDist.toFixed(2)} m`);
        console.log(`     前沿误差: ${error.toFixed(2)}%`);
    }
    
    console.log('\n  📊 测试结论:');
    const linearity = results[3].frontDist / results[1].frontDist;
    const expectedLinearity = velocities[3] / velocities[1];
    const pass = Math.abs(linearity - expectedLinearity) / expectedLinearity < 0.25;
    
    console.log(`     3倍流速距离比: ${linearity.toFixed(2)} (理论值: ${expectedLinearity.toFixed(1)})`);
    console.log(`     速度线性关系: ${pass ? '✅ 良好' : '⚠️ 需关注'}`);
    
    return { linearity, pass, results };
}

async function testLowPermeabilityLayer() {
    console.log('\n\n📋 测试3：低渗透层对污染物迁移的阻滞效果');
    console.log('-'.repeat(70));
    
    class LayeredSolver extends AdvectionDispersionSolver {
        constructor(params) {
            super(params);
            this.layerX = params.layerX || 50;
            this.layerWidth = params.layerWidth || 10;
            this.permeabilityRatio = params.permeabilityRatio || 0.1;
            this.layerY = params.layerY || 20;
            this.layerHeight = params.layerHeight || 20;
        }
        
        step() {
            const newConc = this.createGrid();
            const dt = 0.05;
            const dx = 1;
            const dy = 1;
            const Dx = this.Dx;
            const Dy = this.Dy;
            
            const theta = this.theta;
            const baseVx = this.v * Math.cos(theta);
            const baseVy = this.v * Math.sin(theta);
            
            for (let i = 1; i < this.gridHeight - 1; i++) {
                for (let j = 1; j < this.gridWidth - 1; j++) {
                    const inLowPermLayer = j >= this.layerX && j < this.layerX + this.layerWidth &&
                                           i >= this.layerY && i < this.layerY + this.layerHeight;
                    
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
        gridWidth: 150,
        gridHeight: 60,
        dx: 1,
        dy: 1,
        dt: 0.05,
        dispersion_x: 2,
        dispersion_y: 1,
        flow_direction: 0,
        flow_velocity: 2,
        porosity: 0.3,
        source_concentration: 100,
        sourceX: 25,
        sourceY: 30,
        layerX: 60,
        layerWidth: 8,
        layerY: 15,
        layerHeight: 30
    };
    
    const testCases = [
        { name: '无低渗透层 (均匀介质)', permeabilityRatio: 1.0 },
        { name: '低渗透层 K=0.1', permeabilityRatio: 0.1 },
        { name: '极低渗透层 K=0.01', permeabilityRatio: 0.01 }
    ];
    
    const results = [];
    const timeSteps = 600;
    
    for (const tc of testCases) {
        console.log(`\n  🧪 ${tc.name}`);
        const solver = new LayeredSolver({ ...baseParams, ...tc });
        
        for (let i = 0; i < timeSteps; i++) {
            solver.step();
        }
        
        const conc = solver.concentration;
        
        let beforeLayer = 0, afterLayer = 0;
        let beforeMaxX = 0, afterMaxX = 0;
        let massBefore = 0, massAfter = 0;
        
        for (let i = 0; i < solver.gridHeight; i++) {
            for (let j = 0; j < solver.gridWidth; j++) {
                if (conc[i][j] > 0.5) {
                    if (j < baseParams.layerX) {
                        beforeLayer++;
                        massBefore += conc[i][j];
                        if (j - solver.sourceX > beforeMaxX) {
                            beforeMaxX = j - solver.sourceX;
                        }
                    } else if (j >= baseParams.layerX + baseParams.layerWidth) {
                        afterLayer++;
                        massAfter += conc[i][j];
                        if (j - (baseParams.layerX + baseParams.layerWidth) > afterMaxX) {
                            afterMaxX = j - (baseParams.layerX + baseParams.layerWidth);
                        }
                    }
                }
            }
        }
        
        results.push({
            name: tc.name,
            permeabilityRatio: tc.permeabilityRatio,
            beforeLayer,
            afterLayer,
            beforeMaxX,
            afterMaxX,
            massBefore,
            massAfter
        });
        
        console.log(`     低渗透层位置: x=${baseParams.layerX} ~ ${baseParams.layerX + baseParams.layerWidth}`);
        console.log(`     层前最大扩散: ${beforeMaxX.toFixed(1)} m`);
        console.log(`     穿层后扩散: ${afterMaxX.toFixed(1)} m`);
        console.log(`     层前质量: ${massBefore.toFixed(1)} mg`);
        console.log(`     穿层后质量: ${massAfter.toFixed(1)} mg`);
    }
    
    console.log('\n  📊 测试结论:');
    const ref = results[0];
    const lowPerm = results[1];
    const blockRatio = ref.afterLayer > 0 ? 
        ((ref.afterLayer - lowPerm.afterLayer) / ref.afterLayer * 100) : 100;
    const pass = blockRatio > 30;
    
    console.log(`     相对阻滞率: ${blockRatio.toFixed(1)}%`);
    console.log(`     阻滞效果: ${pass ? '✅ 显著' : '⚠️ 不明显'}`);
    
    return { blockRatio, pass, results };
}

async function testSnapshotGridAccuracy() {
    console.log('\n\n📋 测试4：后端浓度场快照存储的网格精度');
    console.log('-'.repeat(70));
    
    const params = {
        name: '精度测试模拟_' + Date.now(),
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
        for (let i = 0; i < 25; i++) {
            solver.step();
        }
        
        const concData = solver.getConcentrationData();
        await saveSnapshot(simId, t + 1, concData);
        savedSnapshots.push({ timeStep: t + 1, data: concData });
        
        const maxConc = Math.max(...concData.flat());
        const nonZero = concData.flat().filter(x => x > 0.1).length;
        console.log(`     时间步 ${t + 1}: 最大浓度=${maxConc.toFixed(2)} mg/L, 污染网格=${nonZero}`);
    }
    
    console.log('\n  🔍 从数据库读取快照并验证精度...');
    const loadedSnapshots = await getSnapshots(simId);
    
    let totalError = 0;
    let totalCount = 0;
    let maxError = 0;
    let maxErrorLocation = null;
    let errorDist = {};
    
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
                
                const bin = Math.floor(Math.log10(Math.max(error, 1e-20)));
                errorDist[bin] = (errorDist[bin] || 0) + 1;
            }
        }
    }
    
    const meanError = totalError / totalCount;
    const relativeError = meanError / params.source_concentration * 100;
    
    console.log(`\n     网格总数: ${params.gridWidth} x ${params.gridHeight} = ${params.gridWidth * params.gridHeight}`);
    console.log(`     快照数量: ${savedSnapshots.length}`);
    console.log(`     平均绝对误差: ${meanError.toExponential(4)} mg/L`);
    console.log(`     最大绝对误差: ${maxError.toExponential(4)} mg/L ${maxError > 0 ? '@ ' + maxErrorLocation : ''}`);
    console.log(`     相对误差: ${relativeError.toExponential(2)}%`);
    
    const pass = maxError < 1e-9;
    console.log(`\n  📊 测试结论:`);
    console.log(`     网格精度: ${pass ? '✅ 完全精确 (浮点级精度)' : '⚠️ 存在精度损失'}`);
    
    return { meanError, maxError, relativeError, pass };
}

runTests().catch(console.error);
