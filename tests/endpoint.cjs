// Respond only to the fixture's test address. Allow the single public HTTPS connectivity check used by Probes.
const http=require('node:http')
// All fixture profiles share one public destination. Stagger the TLS handshakes
// here so the test relay does not open six sockets to that host at the same instant.
let nextConnect=0
const server=http.createServer((_,res)=>res.writeHead(404).end())
server.on('connect',(req,socket)=>{
 socket.on('error',()=>{})
 if(req.url==='connectivitycheck.gstatic.com:443'){
  const at=Math.max(Date.now(),nextConnect)
  nextConnect=at+160
  setTimeout(()=>{
   if(socket.destroyed)return
   const dest=require('node:net').createConnection(443,'connectivitycheck.gstatic.com',()=>{
    socket.write('HTTP/1.1 200 Connection Established\r\n\r\n')
    socket.pipe(dest).pipe(socket)
   })
   socket.on('close',()=>dest.destroy())
   dest.on('error',()=>socket.destroy())
   dest.setTimeout(10000,()=>dest.destroy())
  },at-Date.now())
  return
 }
 if(!['192.0.2.1:80','192.0.2.2:80'].includes(req.url)){socket.end('HTTP/1.1 403 Forbidden\r\n\r\n');return}
 socket.write('HTTP/1.1 200 Connection Established\r\n\r\n')
 socket.once('data',()=>socket.end('HTTP/1.1 200 OK\r\nContent-Length: 9\r\nConnection: close\r\n\r\nxray-pass'))
})
server.listen(18888,'127.0.0.1',()=>process.send?.('ready'))
