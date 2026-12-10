const { motor } = require('hootcad/physics')
module.exports.main = () => motor({
  name: 'drive', drives: 'arm', shaft: { at: [0, 0, 0], axis: [0, 1, 0] },
  mode: 'position', target: 1
})
