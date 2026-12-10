// Tabletop arm. Dimensions in millimetres.
const { cuboid, cylinder, cylinderElliptic } = require('@jscad/modeling').primitives
const { translate, rotateX, rotateY } = require('@jscad/modeling').transforms
const { union, subtract } = require('@jscad/modeling').booleans
const { hull } = require('@jscad/modeling').hulls
const { colorize } = require('@jscad/modeling').colors
const { part, motor, bolted } = require('hootcad/physics')

const getParameterDefinitions = () => [
  { name: 'armLift', type: 'slider', initial: -0.6, min: -1.2, max: 0.4,
    step: 0.05, caption: 'Arm motor target (radians; negative raises the arm)' }
]

const block = (at, size) => translate(at, cuboid({ size }))
const axle = (at, radius, length) =>
  translate(at, rotateX(Math.PI / 2, cylinder({ radius, height: length, segments: 32 })))
const hole = (at, radius, length) =>
  translate(at, cylinder({ radius, height: length, segments: 24 }))
const assembled = solid => translate([0, 0, 24],
  rotateY(-0.6, translate([0, 0, -24], solid)))
const location = ([x, y, z]) => [
  x * Math.cos(0.6) - (z - 24) * Math.sin(0.6), y,
  24 + x * Math.sin(0.6) + (z - 24) * Math.cos(0.6)
]

const main = (params) => {
  const lift = typeof params.armLift === 'number' ? params.armLift : -0.6
  const gray = [0.46, 0.51, 0.57]
  const orange = [0.88, 0.43, 0.20]
  const blue = [0.20, 0.53, 0.76]

  // Base plate: 48 x 60 x 4, four M4 clearance holes.
  const plate = subtract(block([0, 0, 2], [48, 60, 4]),
    ...[-18, 18].flatMap(x => [-24, 24].map(y => hole([x, y, 2], 2.2, 6))),
    ...[-11, 11].flatMap(x => [-10, 10].map(y => hole([x, y, 2], 1.25, 6))))

  // Bolt-on bearing feet, M3 holes, and 5.7 mm bores for a 5 mm axle.
  const support = y => subtract(
    union(block([0, y, 5.65], [30, 12, 3]),
      block([0, y, 20], [18, 4, 28])),
    axle([0, y, 24], 2.85, 16),
    ...[-11, 11].map(x => hole([x, y, 5.65], 1.7, 5)),
    ...[-6, 6].flatMap(x => [-6, 6].map(z => axle([x, y, 24 + z], 1.2, 6))))

  // Shoulder housing and four-hole flange bolt to the left upright.
  const shoulderHousing = subtract(
    union(block([0, -18, 24], [16, 8, 16]),
      block([0, -13, 24], [18, 2, 18])),
    axle([0, -18, 24], 4, 14),
    ...[-6, 6].flatMap(x => [-6, 6].map(z => axle([x, -13, 24 + z], 1.2, 5))),
    block([8, -18, 24], [7, 5, 6]))
  const base = part(colorize(gray, union(plate, support(-10), support(10), shoulderHousing)),
    { name: 'base', fixed: true, collider: 'mesh', friction: 0.6 })

  // Hub: 2 mm side gaps to the uprights. Axial M2 screws retain both journals.
  // The beam and fork bridge are integral with the hub.
  const hub = subtract(axle([0, 0, 24], 6, 12), axle([0, 0, 24], 1.1, 14))
  const leftShaft = part(colorize(gray, subtract(axle([0, -15, 24], 2.5, 18), axle([0, -15, 24], 1.1, 20))),
    { name: 'shoulder-shaft', collider: 'hull', density: 0.3 })
  const rightShaft = part(colorize(gray, subtract(axle([0, 10, 24], 2.5, 8), axle([0, 10, 24], 1.1, 10))),
    { name: 'shoulder-journal', collider: 'hull', density: 0.3 })
  const beam = subtract(block([22, 0, 24], [44, 6, 6]),
    ...[8, 40].map(x => hole([x, 0, 24], 1.7, 8)))
  const bridge = subtract(block([44, 0, 18.5], [6, 18, 5]),
    ...[-6.5, 6.5].map(y => translate([46, y, 18], rotateY(Math.PI / 2,
      cylinder({ radius: 1.1, height: 8, segments: 24 })))))
  const arm = part(colorize(orange, assembled(union(hub, beam, bridge))),
    { name: 'arm', collider: 'hull', density: 0.3 })
  bolted({ name: 'shoulder-coupling', heldBy: 'arm', part: 'shoulder-shaft', at: [0, -6, 24] })
  bolted({ name: 'shoulder-end', heldBy: 'arm', part: 'shoulder-journal', at: [0, 6, 24] })

  // Split fork cheeks: tapered bearing seats, 0.6 mm radial clearance.
  // The left bars enclose the tip motor and rotor; the lower bar is its mounting flange.
  // Separate convex bars preserve the bore and the wheel gap in collision checks.
  const fork = []
  for (const side of ['left', 'right']) {
    const ends = side === 'left' ? [-18, -5] : [5, 8]
    const y = (ends[0] + ends[1]) / 2
    const depth = ends[1] - ends[0]
    for (const label of ['lower', 'upper', 'near', 'far']) {
      const name = `${side}-${label}`
      const sections = ends.map(end => {
        const clearance = end < 0
          ? 2.1 + (end + 18) * 3.5 / 15.5
          : 2.1 + (9 - end) * 3.5 / 6.5
        if (label === 'lower') return block([58.875, end, (16 + 24 - clearance - 0.1) / 2], [23.25, 0.01, 7.9 - clearance])
        if (label === 'upper') return block([60, end, (32 + 24 + clearance + 0.1) / 2], [21, 0.01, 7.9 - clearance])
        if (label === 'near') return block([(49.5 + 60 - clearance) / 2, end, 24], [10.5 - clearance, 0.01, 2 * clearance - 0.2])
        return block([(70.5 + 60 + clearance) / 2, end, 24], [10.5 - clearance, 0.01, 2 * clearance - 0.2])
      })
      const holes = label === 'lower' || label === 'upper'
        ? [52.5, 67.5].map(x => hole([x, y, 24], 1.1, 20))
        : [hole([label === 'near' ? 52.5 : 67.5, y, 24], 1.1, 20)]
      if (label === 'lower') holes.push(translate([49, side === 'left' ? -6.5 : 6.5, 18],
        rotateY(Math.PI / 2, cylinder({ radius: 1.1, height: 8, segments: 24 }))))
      const solid = subtract(hull(...sections), ...holes)
      fork.push(part(colorize(side === 'left' ? gray : orange, assembled(solid)),
        { name, collider: 'hull', density: 0.15 }))
    }
    bolted({ name: `${side}-foot`, heldBy: 'arm', part: `${side}-lower`, at: location([47, y, 18]) })
    bolted({ name: `${side}-near-bolts`, heldBy: `${side}-lower`, part: `${side}-near`, at: location([52.5, y, 24]) })
    bolted({ name: `${side}-far-bolts`, heldBy: `${side}-lower`, part: `${side}-far`, at: location([67.5, y, 24]) })
    bolted({ name: `${side}-cap`, heldBy: `${side}-lower`, part: `${side}-upper`, at: location([52.5, y, 24]) })
  }

  // Wheel: 2.5 mm cheek gaps and a 3 mm axle with tapered bearing journals.
  // An off-centre hole shows rotation. The left journal couples the shaft to the rotor.
  const wheel = part(colorize(blue, assembled(subtract(union(
    axle([60, 0, 24], 5, 5),
    axle([60, 0, 24], 2.2, 9),
    axle([60, -4.5, 24], 1.5, 27),
    translate([60, -10.25, 24], rotateX(Math.PI / 2, cylinderElliptic({
      height: 15.5, startRadius: [5, 5], endRadius: [1.5, 1.5], segments: 32 }))),
    translate([60, 5.75, 24], rotateX(Math.PI / 2, cylinderElliptic({
      height: 6.5, startRadius: [1.5, 1.5], endRadius: [5, 5], segments: 32 })))),
    axle([62, 0, 26], 1, 40)))),
    { name: 'wheel', collider: 'hull', density: 0.1 })

  motor({ name: 'shoulder', mount: 'base', drives: 'arm',
    shaft: { at: [0, 0, 24], axis: [0, 1, 0] },
    mode: 'position', target: lift })
  motor({ name: 'tip', mount: 'arm', drives: 'wheel',
    shaft: { at: location([60, 0, 24]), axis: [0, 1, 0] },
    mode: 'velocity', target: 2 })

  return [base, arm, leftShaft, rightShaft, ...fork, wheel]
}

module.exports = { main, getParameterDefinitions }
