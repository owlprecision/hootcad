import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import companion from '../src/physics.js';
import legacy from '../src/vectisJscad.js';
import modeling from '@jscad/modeling';
import { verifyAssembly, proveMovement } from './physicsProof.js';

const { cuboid } = modeling.primitives;

test('neutral primitives and legacy alias share one unchanged-geometry registry', () => {
	assert.equal(companion, legacy);
	companion.__resetDeclarations();
	const solid = cuboid();
	assert.equal(companion.part(solid, { name: 'base', fixed: true, collider: 'mesh' }), solid);
	legacy.body(cuboid(), { name: 'arm', density: 2 });
	companion.part(cuboid(), { name: 'wheel', friction: 0.4, restitution: 0.1 });
	companion.hinge({ name: 'bearing', axle: { heldBy: 'base', at: [0, 0, 0], axis: [0, 1, 0] }, part: 'arm' });
	companion.motor({ name: 'drive', mount: 'arm', drives: 'wheel', shaft: { at: [1, 0, 0], axis: [0, 1, 0] }, mode: 'velocity', target: 2 });
	companion.slide({ name: 'rail', heldBy: 'base', part: 'wheel', at: [0, 0, 0], axis: [1, 0, 0], motor: { mode: 'position', target: 3 } });
	companion.ball({ name: 'socket', heldBy: 'base', part: 'wheel', at: [0, 0, 0] });
	companion.bolted({ name: 'flange', heldBy: 'base', part: 'wheel' });
	const declarations = legacy.__drainDeclarations();
	assert.deepEqual(declarations.joints.map(joint => joint.type), ['revolute', 'revolute', 'prismatic', 'spherical', 'fixed']);
	assert.deepEqual(declarations.joints[0].bodies, ['base', 'arm']);
	assert.deepEqual(declarations.joints[4].pivot, [0, 0, 0], 'Omitted bolt point must preserve assembled offsets, not join the centres');
	assert.deepEqual(declarations.joints[1].motor, { mode: 'velocity', target: 2, stiffness: undefined, damping: undefined });
	assert.equal(declarations.bodies[1].density, 2);
	assert.equal(declarations.bodies[2].friction, 0.4);
	assert.equal(companion.__drainDeclarations().bodies.length, 0);
});

test('neutral diagnostics reject missing hardware, bad axes, targets and duplicate names', () => {
	companion.__resetDeclarations();
	companion.part(cuboid(), { name: 'base', fixed: true });
	companion.part(cuboid(), { name: 'arm' });
	const drive = { name: 'drive', mount: 'base', drives: 'arm', shaft: { at: [0, 0, 0], axis: [0, 1, 0] }, mode: 'position', target: 1 };
	const invalid = [
		() => companion.part(cuboid(), {}),
		() => companion.part(cuboid(), { name: 'arm' }),
		() => companion.part(cuboid(), { name: 'other', fixed: 1 }),
		() => companion.part(cuboid(), { name: 'other', collider: 'mesh' }),
		() => companion.hinge({ name: 'hinge', part: 'arm' }),
		() => companion.hinge({ name: 'hinge', axle: { at: [0, 0, 0], axis: [0, 1, 0] }, part: 'arm' }),
		() => companion.motor({ ...drive, mount: 'missing' }),
		() => companion.motor({ ...drive, drives: 'base' }),
		() => companion.motor({ ...drive, name: undefined }),
		() => companion.motor({ ...drive, mode: undefined }),
		() => companion.motor({ ...drive, target: NaN }),
		() => companion.motor({ ...drive, shaft: { at: [0, 0, 0], axis: [0, 0, 0] } }),
		() => companion.slide({ name: 'rail', heldBy: 'base', part: 'arm', at: [0, 0, 0] }),
		() => companion.ball({ name: 'ball', heldBy: 'base', part: 'arm', at: [0, Infinity, 0] }),
		() => companion.bolted({ name: 'bolts', part: 'arm' }),
		() => companion.part(cuboid(), null)
	];
	for (const run of invalid) {
		assert.throws(run, error => /^hootcad\/physics:/.test(error.message) && !/vectis|rapier|photonic/i.test(error.message));
	}
	companion.motor(drive);
	assert.throws(() => companion.motor(drive), /already declared/);
	companion.__resetDeclarations();
});

function evaluateExample(target = -0.6) {
	companion.__resetDeclarations();
	const source = fs.readFileSync(path.join(process.cwd(), 'examples/physics-arm.jscad'), 'utf8');
	const module = { exports: {} };
	new Function('require', 'module', source)(name => {
		if (name === 'hootcad/physics') return companion;
		if (name === '@jscad/modeling') return modeling;
		throw new Error(`Unexpected module ${name}`);
	}, module);
	const geometries = module.exports.main({ armLift: target });
	const declarations = companion.__drainDeclarations();
	return {
		entities: geometries.map(geometry => ({ type: 'geom3', ...geometry })),
		physics: {
			bodies: declarations.bodies.map(({ geometry, ...body }) => ({ ...body, entityIndex: geometries.indexOf(geometry) })),
			joints: declarations.joints, warnings: []
		}
	};
}

test('connected arm assembly reaches target, spins tip and resets every part', async () => {
	const result = evaluateExample();
	verifyAssembly(result);
	console.log('ASSEMBLY_PROOF', JSON.stringify(await proveMovement(result)));
});

test('both slider limits retain movement, clearance, framing and reset', async () => {
	for (const target of [-1.2, 0.4]) {
		console.log('LIMIT_PROOF', target, JSON.stringify(await proveMovement(evaluateExample(target))));
	}
});

test('fork screw lands retain material and the wheel witness bore passes through the rotor', () => {
	const { entities, physics } = evaluateExample();
	const entity = name => entities[physics.bodies.find(body => body.name === name).entityIndex];
	const { translate, rotateY, rotateX } = modeling.transforms;
	const assembled = solid => translate([0, 0, 24], rotateY(-0.6, translate([0, 0, -24], solid)));
	const volume = (name, probe) => Math.abs(modeling.measurements.measureVolume(
		modeling.booleans.intersect(entity(name), assembled(probe))));
	for (const [name, x] of [['left-near', 50.8], ['left-far', 69.2]]) {
		const probe = translate([x, -11.5, 24], cuboid({ size: [0.2, 1, 1] }));
		assert.ok(volume(name, probe) > 0.19, `${name} needs material outside its screw hole`);
	}
	const bore = translate([62, 0, 26], rotateX(Math.PI / 2,
		modeling.primitives.cylinder({ radius: 0.6, height: 35, segments: 16 })));
	assert.ok(volume('wheel', bore) < 1e-6, 'The rotation witness must not be capped by the rotor');
});
