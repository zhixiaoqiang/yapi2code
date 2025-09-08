const path = require('node:path')

module.exports = {
  target: 'node',
  mode: 'production',
  entry: './src/index.ts',
  output: {
    path: path.resolve(__dirname, '..', '..', 'dist'),
    filename: 'server.js',
    library: {
      type: 'commonjs2',
    },
  },
  resolve: {
    extensions: ['.ts', '.js'],
  },
  watchOptions: {
    ignored: /node_modules/,
    poll: true,
  },
  // 使用适合调试的 source map 格式
  devtool: 'source-map',
}
