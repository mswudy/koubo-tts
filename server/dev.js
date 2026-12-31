'use strict';
/** 开发模式：单独起服务，用浏览器打开调试 */
const path = require('path');
const { AppServer, newToken } = require('./server');

const dataDir = process.env.KOUBO_DATA_DIR || path.join(__dirname, '..', 'data');
const token = process.env.KOUBO_TOKEN || newToken();
const app = new AppServer({
  dataDir,
  webDir: path.join(__dirname, '..', 'web'),
  token
});

const port = Number(process.env.PORT || 7788);
app.listen(port).then(({ port }) => {
  console.log(`口播配音 已启动: http://127.0.0.1:${port}/`);
  console.log(`数据目录: ${dataDir}`);
  console.log(`TOKEN=${token}`);
});
