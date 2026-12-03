'use strict';

const { execFileSync } = require('node:child_process');
const { copyFileSync } = require('node:fs');
const { dirname, join } = require('node:path');

const sdk = dirname(require.resolve('@primuslabs/zktls-core-sdk/package.json'));
execFileSync(process.execPath, [require.resolve('node-gyp/bin/node-gyp.js'), 'rebuild'], {
  cwd: sdk,
  stdio: 'inherit',
});
if (process.platform === 'linux') {
  copyFileSync(join(sdk, 'native/libprimus-zk.so'), join(sdk, 'build/Release/libprimus-zk.so'));
}
require(join(sdk, 'build/Release/primus-zktls-native.node'));
