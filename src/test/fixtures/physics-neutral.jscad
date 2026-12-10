const { cuboid } = require('@jscad/modeling').primitives
const { part, hinge, motor, slide, ball, bolted } = require('hootcad/physics')
const { body, joint } = require('@codecube/vectis/jscad')
if (require('hootcad/physics') !== require('@codecube/vectis/jscad')) throw new Error('Physics aliases must share one registry')

module.exports.main = () => {
  const base = part(cuboid(), { name: 'base', fixed: true })
  const arm = body(cuboid(), { name: 'arm' })
  hinge({ name: 'bearing', axle: { heldBy: 'base', at: [0, 0, 0], axis: [0, 1, 0] }, part: 'arm' })
  motor({ name: 'drive', mount: 'base', drives: 'arm', shaft: { at: [0, 0, 0], axis: [0, 1, 0] }, mode: 'position', target: 0.6 })
  slide({ name: 'rail', heldBy: 'base', part: 'arm', at: [0, 0, 0], axis: [1, 0, 0], motor: { mode: 'velocity', target: 2 } })
  ball({ name: 'socket', heldBy: 'base', part: 'arm', at: [0, 0, 0] })
  bolted({ name: 'flange', heldBy: 'base', part: 'arm' })
  joint({ name: 'legacy', type: 'fixed', bodies: ['base', 'arm'] })
  return [base, arm]
}
