const path = require('path');

module.exports = {
	mode: 'development',
	target: 'node',
	entry: './scripts/physics.test.js',
	output: { path: path.resolve(__dirname, '../.physics-test'), filename: 'tests.cjs', clean: true },
	resolve: {
		alias: { 'three$': path.resolve(__dirname, '../node_modules/three/build/three.module.js') }
	},
	devtool: 'source-map'
};
