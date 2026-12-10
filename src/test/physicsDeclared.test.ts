import * as assert from 'assert';
import * as vscode from 'vscode';
import * as fs from 'fs';
import * as path from 'path';
import { createRequire } from 'module';
import { executeJscadFileFull } from '../jscadEngine';

// Declared physics: a script
// declares bodies, joints, and motors through require('@codecube/vectis/jscad');
// the host collects the declarations and binds them to the render payload.
suite('Declared Physics', () => {
	let extensionPath: string;
	const fixturesPath = path.resolve(__dirname, '../../src/test/fixtures');

	const mockOutputChannel = {
		name: 'Test Output Channel',
		append: () => { /* no-op */ },
		appendLine: () => { /* no-op */ },
		replace: () => { /* no-op */ },
		clear: () => { /* no-op */ },
		show: () => { /* no-op */ },
		hide: () => { /* no-op */ },
		dispose: () => { /* no-op */ }
	} as unknown as vscode.OutputChannel;

	suiteSetup(async () => {
		const ext = vscode.extensions.getExtension('owlprecision.hootcad');
		assert.ok(ext, 'Extension should be available');
		if (!ext.isActive) {
			await ext.activate();
		}
		extensionPath = ext.extensionPath;
	});

	test('Host collects the fixture script declarations, bound by identity', async () => {
		const fixture = path.join(fixturesPath, 'physics-declared.jscad');
		const { entities, physics } = await executeJscadFileFull(fixture, mockOutputChannel);

		assert.strictEqual(entities.length, 2, 'Fixture returns two solids');
		assert.ok(physics, 'Physics declarations should be collected');

		assert.strictEqual(physics.bodies.length, 2, 'Only the returned bodies are collected');
		const [base, arm] = physics.bodies;
		assert.strictEqual(base.name, 'base');
		assert.strictEqual(base.type, 'fixed');
		assert.strictEqual(base.entityIndex, 0);
		assert.strictEqual(arm.name, 'arm');
		assert.strictEqual(arm.entityIndex, 1);
		assert.strictEqual(arm.density, 2);

		assert.strictEqual(physics.joints.length, 1, 'The dangling joint is dropped');
		const [shoulder] = physics.joints;
		assert.strictEqual(shoulder.name, 'shoulder');
		assert.strictEqual(shoulder.type, 'revolute');
		assert.deepStrictEqual(shoulder.bodies, ['base', 'arm']);
		assert.deepStrictEqual(shoulder.pivot, [0, 0, 13]);
		assert.deepStrictEqual(shoulder.axis, [0, 1, 0]);
		assert.strictEqual(shoulder.motor?.mode, 'position');
		assert.strictEqual(shoulder.motor?.target, 0.5);

		assert.strictEqual(physics.warnings.length, 2, 'Ghost body and dangling joint both warn');
		assert.ok(physics.warnings.some((w) => w.includes('"ghost"')), 'A warning names the unreturned body');
		assert.ok(physics.warnings.some((w) => w.includes('"dangling"')), 'A warning names the dropped joint');
	});

	test('A script without declarations collects no physics', async () => {
		const fixture = path.join(fixturesPath, 'valid-cube.jscad');
		const { physics } = await executeJscadFileFull(fixture, mockOutputChannel);
		assert.strictEqual(physics, null);
	});

	test('Companion module validates declarations in plain words', () => {
		const requireFromHere = createRequire(__filename);
		const companion = requireFromHere(path.join(extensionPath, 'src', 'vectisJscad.js'));
		const { cuboid } = requireFromHere('@jscad/modeling').primitives;

		companion.__resetDeclarations();
		assert.throws(
			() => companion.body(cuboid({ size: [1, 1, 1] }), {}),
			/needs a name/
		);
		companion.body(cuboid({ size: [1, 1, 1] }), { name: 'block' });
		assert.throws(
			() => companion.body(cuboid({ size: [1, 1, 1] }), { name: 'block' }),
			/already declared/
		);
		assert.throws(
			() => companion.body(cuboid({ size: [1, 1, 1] }), { name: 'flat', collider: 'mesh' }),
			/only a fixed body can carry/
		);
		assert.throws(
			() => companion.joint({ type: 'spherical', bodies: ['block', 'other'], pivot: [0, 0, 0], motor: { mode: 'position', target: 1 } }),
			/motors exist only on revolute and prismatic/
		);
		const drained = companion.__drainDeclarations();
		assert.strictEqual(drained.bodies.length, 1);
		assert.strictEqual(companion.__drainDeclarations().bodies.length, 0, 'Drain clears the registry');
	});

	test('Preview carries the physics inspector panel', () => {
		const htmlPath = path.join(extensionPath, 'dist', 'webview', 'renderer.html');
		const html = fs.readFileSync(htmlPath, 'utf8');
		assert.ok(html.includes('id="physics-panel"'), 'Preview should include the physics panel');
		assert.ok(html.includes('id="physics-content"'), 'Preview should include the physics panel content');

		const rendererPath = path.join(extensionPath, 'dist', 'webview', 'renderer.js');
		const rendererCode = fs.readFileSync(rendererPath, 'utf8');
		assert.ok(rendererCode.includes('function updatePhysicsPanel'), 'Renderer should build the inspector');
		assert.ok(rendererCode.includes('function refreshPhysicsPanel'), 'Renderer should refresh the inspector');
		assert.ok(rendererCode.includes('setJointMotor'), 'Renderer should wire motor overrides to the simulation');

		const cssPath = path.join(extensionPath, 'dist', 'webview', 'preview.css');
		const css = fs.readFileSync(cssPath, 'utf8');
		assert.ok(css.includes('#physics-panel'), 'Styles should cover the physics panel');
	});

	test('Inspector source keeps overrides session-only', () => {
		const sourcePath = path.join(extensionPath, 'src', 'webview', 'physicsPanel.js');
		const source = fs.readFileSync(sourcePath, 'utf8');
		assert.ok(!source.includes('Declarations live in the script'), 'Panel copy should name objects and actions only');
		assert.ok(source.includes('export function updatePhysicsPanel'), 'Panel module should export its builder');
	});

	test('Packaging ships the companion module the host resolves at runtime', () => {
		// jscadEngine resolves require('@codecube/vectis/jscad') to
		// src/vectisJscad.js next to the installed extension; src/** is
		// excluded from the package, so the ignore file must carve it back in.
		const ignorePath = path.join(extensionPath, '.vscodeignore');
		const ignore = fs.readFileSync(ignorePath, 'utf8');
		assert.ok(
			ignore.split('\n').some((line) => line.trim() === '!src/vectisJscad.js'),
			'.vscodeignore should un-exclude src/vectisJscad.js so declared scripts run from the packaged extension'
		);
	});

	test('Both evaluator paths collect all neutral primitives into one registry', async () => {
		const { physics } = await executeJscadFileFull(path.join(fixturesPath, 'physics-neutral.jscad'), mockOutputChannel);
		assert.ok(physics);
		assert.deepStrictEqual(physics.bodies.map(body => body.name), ['base', 'arm']);
		assert.deepStrictEqual(physics.joints.map(joint => joint.type), ['revolute', 'revolute', 'prismatic', 'spherical', 'fixed', 'fixed']);
		assert.deepStrictEqual(physics.warnings, []);
		assert.strictEqual(physics.joints[1].motor?.target, 0.6);
		assert.strictEqual(physics.joints[2].motor?.mode, 'velocity');
	});

	test('Neutral evaluator errors name missing holders and recover on the next run', async () => {
		await assert.rejects(executeJscadFileFull(path.join(fixturesPath, 'physics-invalid.jscad'), mockOutputChannel),
			/^Error: hootcad\/physics: mount must be a non-empty name$/);
		const { physics } = await executeJscadFileFull(path.join(fixturesPath, 'physics-neutral.jscad'), mockOutputChannel);
		assert.strictEqual(physics?.bodies.length, 2);
	});

	test('Example evaluator collects the connected two-motor assembly and parameter target', async () => {
		const demoPath = path.join(extensionPath, 'examples', 'physics-arm.jscad');
		const { entities, physics } = await executeJscadFileFull(demoPath, mockOutputChannel, { armLift: -1 });
		assert.strictEqual(entities.length, 13);
		assert.strictEqual(physics?.bodies.length, 13);
		assert.strictEqual(physics?.joints.length, 12);
		assert.deepStrictEqual(physics?.warnings, []);
		assert.strictEqual(physics?.joints.find(joint => joint.name === 'shoulder')?.motor?.target, -1);
		assert.strictEqual(physics?.joints.find(joint => joint.name === 'tip')?.motor?.target, 2);
		const ignore = fs.readFileSync(path.join(extensionPath, '.vscodeignore'), 'utf8');
		assert.ok(ignore.split('\n').includes('!src/physics.js'));
	});
});
