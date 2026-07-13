const express = require('express');
const app = express();
const path = require('path');
app.use(express.static(path.join(__dirname, 'dist')));
app.get('*', (req, res) => res.sendFile(path.join(__dirname, 'dist', 'index.html')));
const server = app.listen(3003, () => {
  const http = require('http');
  http.get('http://localhost:3003/', (res) => {
    let data = '';
    res.on('data', (c) => data += c);
    res.on('end', () => {
      console.log('HTML:', data.substring(0, 300));
      server.close();
    });
  });
});
