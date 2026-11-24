const levels = ['off', 'low', 'high', 'max'];
const { pickEffort } = await import('./src/effort.ts');
console.log('pickEffort(distill) =', pickEffort('distill', levels));
console.log('pickEffort(judge)   =', pickEffort('judge', levels));
console.log('pickEffort(source)  =', pickEffort('source', levels));
