/*
 * Local chess engine for Extended FG Demon List.
 * Provides the chess.js 0.13-style API used by this project.
 * Includes legal move validation, castling, en passant, promotion,
 * check/checkmate, stalemate, repetition and move counters.
 */
(function (root) {
  'use strict';
  const START = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';
  const files = 'abcdefgh';
  const inside = (r,c) => r>=0 && r<8 && c>=0 && c<8;
  const colorOf = p => !p ? null : p===p.toUpperCase() ? 'w' : 'b';
  const typeOf = p => p ? p.toLowerCase() : null;
  const sq = (r,c) => files[c] + (8-r);
  const rc = s => ({r:8-Number(s[1]),c:files.indexOf(s[0])});
  const copy = s => ({b:s.b.map(row=>row.slice()),turn:s.turn,castle:s.castle,ep:s.ep,half:s.half,full:s.full});

  function Chess(fen) {
    if (!(this instanceof Chess)) return new Chess(fen);
    this.reset();
    if (fen && fen !== START) this.load(fen);
  }
  Chess.prototype.reset = function(){ this.load(START); };
  Chess.prototype.load = function(fen){
    const p=String(fen).trim().split(/\s+/); if(p.length!==6) return false;
    const rows=p[0].split('/'); if(rows.length!==8 || !/^[wb]$/.test(p[1]) || !/^(K?Q?k?q?|-)$/ .test(p[2]) || !/^(-|[a-h][36])$/.test(p[3])) return false;
    const b=[];
    for(let r=0;r<8;r++){ const row=[]; for(const ch of rows[r]) { if(/[1-8]/.test(ch)){for(let n=0;n<+ch;n++)row.push(null);} else if(/[prnbqkPRNBQK]/.test(ch)) row.push(ch); else return false; } if(row.length!==8)return false; b.push(row); }
    if(b.flat().filter(x=>x==='K').length!==1 || b.flat().filter(x=>x==='k').length!==1)return false;
    const half=Number(p[4]),full=Number(p[5]); if(!Number.isInteger(half)||half<0||!Number.isInteger(full)||full<1)return false;
    this.s={b,turn:p[1],castle:p[2]==='-'?'':p[2],ep:p[3],half,full}; this.hist=[];this.sans=[];this.positions=[this.fen()];return true;
  };
  Chess.prototype.fen=function(){const s=this.s;let rows=s.b.map(row=>{let out='',n=0;for(const p of row){if(!p)n++;else{if(n)out+=n,n=0;out+=p;}}if(n)out+=n;return out;}).join('/');return `${rows} ${s.turn} ${s.castle||'-'} ${s.ep} ${s.half} ${s.full}`;};
  Chess.prototype.turn=function(){return this.s.turn;};
  Chess.prototype.board=function(){return this.s.b.map((row,r)=>row.map((p,c)=>p?{type:typeOf(p),color:colorOf(p),square:sq(r,c)}:null));};
  Chess.prototype.get=function(square){if(!/^[a-h][1-8]$/.test(square))return null;const {r,c}=rc(square),p=this.s.b[r][c];return p?{type:typeOf(p),color:colorOf(p)}:null;};
  Chess.prototype._attacked=function(r,c,by,s=this.s){
    const b=s.b, pawnDir=by==='w'?-1:1, pr=r-pawnDir;
    for(const dc of [-1,1])if(inside(pr,c+dc)&&b[pr][c+dc]===(by==='w'?'P':'p'))return true;
    for(const [dr,dc] of [[-2,-1],[-2,1],[-1,-2],[-1,2],[1,-2],[1,2],[2,-1],[2,1]])if(inside(r+dr,c+dc)&&b[r+dr][c+dc]===(by==='w'?'N':'n'))return true;
    for(const [dr,dc] of [[-1,-1],[-1,1],[1,-1],[1,1],[-1,0],[1,0],[0,-1],[0,1]]){let rr=r+dr,cc=c+dc,dist=1;while(inside(rr,cc)){const p=b[rr][cc];if(p){if(colorOf(p)===by){const t=typeOf(p);if(t==='q'||t==='k'&&dist===1||((dr===0||dc===0)?t==='r':t==='b'))return true;}break;}rr+=dr;cc+=dc;dist++;}}
    return false;
  };
  Chess.prototype._check=function(color=this.s.turn,s=this.s){let k=null;for(let r=0;r<8;r++)for(let c=0;c<8;c++)if(s.b[r][c]===(color==='w'?'K':'k'))k=[r,c];return !k||this._attacked(k[0],k[1],color==='w'?'b':'w',s);};
  Chess.prototype._pseudo=function(s=this.s){const out=[],b=s.b,us=s.turn,them=us==='w'?'b':'w',forward=us==='w'?-1:1;const add=(fr,fc,tr,tc,extra={})=>{const piece=b[fr][fc],dest=b[tr][tc];if(dest&&colorOf(dest)===us)return;if(dest&&typeOf(dest)==='k')return;const base={color:us,from:sq(fr,fc),to:sq(tr,tc),piece:typeOf(piece),flags:dest?'c':'n',...extra};if(typeOf(piece)==='p'&&(tr===0||tr===7)){for(const promotion of ['q','r','b','n'])out.push({...base,promotion,flags:base.flags+'p'});}else out.push(base);};
    for(let r=0;r<8;r++)for(let c=0;c<8;c++){const p=b[r][c];if(!p||colorOf(p)!==us)continue;const t=typeOf(p);
      if(t==='p'){let nr=r+forward;if(inside(nr,c)&&!b[nr][c]){add(r,c,nr,c);if(r===(us==='w'?6:1)&&!b[nr+forward][c])add(r,c,nr+forward,c,{flags:'b'});}for(const dc of [-1,1]){const nc=c+dc;if(!inside(nr,nc))continue;if(b[nr][nc]&&colorOf(b[nr][nc])===them)add(r,c,nr,nc);else if(sq(nr,nc)===s.ep)add(r,c,nr,nc,{flags:'e'});}}
      else {const dirs=t==='n'?[[-2,-1],[-2,1],[-1,-2],[-1,2],[1,-2],[1,2],[2,-1],[2,1]]:t==='k'?[[-1,-1],[-1,0],[-1,1],[0,-1],[0,1],[1,-1],[1,0],[1,1]]:t==='b'?[[-1,-1],[-1,1],[1,-1],[1,1]]:t==='r'?[[-1,0],[1,0],[0,-1],[0,1]]:[[-1,-1],[-1,0],[-1,1],[0,-1],[0,1],[1,-1],[1,0],[1,1]];for(const [dr,dc] of dirs){let nr=r+dr,nc=c+dc;while(inside(nr,nc)){if(b[nr][nc]&&colorOf(b[nr][nc])===us)break;add(r,c,nr,nc);if(b[nr][nc]||t==='n'||t==='k')break;nr+=dr;nc+=dc;}}
        if(t==='k'&&r===(us==='w'?7:0)&&c===4&&!this._check(us,s)){const row=r,king=us==='w'?'K':'k',rook=us==='w'?'R':'r';if(s.castle.includes(us==='w'?'K':'k')&&b[row][7]===rook&&!b[row][5]&&!b[row][6]&&!this._attacked(row,5,them,s)&&!this._attacked(row,6,them,s))out.push({color:us,from:sq(r,c),to:sq(r,6),piece:'k',flags:'k'});if(s.castle.includes(us==='w'?'Q':'q')&&b[row][0]===rook&&!b[row][1]&&!b[row][2]&&!b[row][3]&&!this._attacked(row,3,them,s)&&!this._attacked(row,2,them,s))out.push({color:us,from:sq(r,c),to:sq(r,2),piece:'k',flags:'q'});}
      }
    }return out;};
  Chess.prototype._apply=function(m,s=this.s){const n=copy(s),a=rc(m.from),z=rc(m.to),p=n.b[a.r][a.c];n.b[a.r][a.c]=null;if(m.flags.includes('e'))n.b[a.r+(s.turn==='w'?1:-1)][z.c]=null;if(m.flags.includes('k')){n.b[z.r][5]=n.b[z.r][7];n.b[z.r][7]=null;}if(m.flags.includes('q')){n.b[z.r][3]=n.b[z.r][0];n.b[z.r][0]=null;}n.b[z.r][z.c]=m.promotion?(s.turn==='w'?m.promotion.toUpperCase():m.promotion):p;
    let rights=n.castle;if(p==='K')rights=rights.replace(/[KQ]/g,'');if(p==='k')rights=rights.replace(/[kq]/g,'');const rookSquares={'a1':'Q','h1':'K','a8':'q','h8':'k'};if(rookSquares[m.from])rights=rights.replace(rookSquares[m.from],'');if(rookSquares[m.to])rights=rights.replace(rookSquares[m.to],'');n.castle=rights;n.ep=typeOf(p)==='p'&&Math.abs(a.r-z.r)===2?sq((a.r+z.r)/2,a.c):'-';n.half=typeOf(p)==='p'||m.flags.includes('c')||m.flags.includes('e')?0:s.half+1;if(s.turn==='b')n.full++;n.turn=s.turn==='w'?'b':'w';return n;};
  Chess.prototype._legal=function(s=this.s){return this._pseudo(s).filter(m=>!this._check(s.turn,this._apply(m,s)));};
  Chess.prototype.moves=function(opts={}){let ms=this._legal();if(opts.square)ms=ms.filter(m=>m.from===opts.square);if(opts.verbose)return ms.map(m=>({...m}));return ms.map(m=>this._san(m,ms));};
  Chess.prototype._san=function(m,all){if(m.flags==='k')return 'O-O';if(m.flags==='q')return 'O-O-O';let p=m.piece.toUpperCase(),capture=m.flags.includes('c')||m.flags.includes('e'),s='';if(p!=='P'){s=p;const amb=all.filter(x=>x!==m&&x.piece===m.piece&&x.to===m.to);if(amb.length)s+=amb.some(x=>x.from[0]===m.from[0])?m.from[1]:m.from[0];}else if(capture)s=m.from[0];s+=(capture?'x':'')+m.to+(m.promotion?'='+m.promotion.toUpperCase():'');const next=this._apply(m);if(this._check(next.turn,next))s+=this._legal(next).length?'+':'#';return s;};
  Chess.prototype.move=function(input){let ms=this._legal(),m;if(typeof input==='string'){m=ms.find(x=>this._san(x,ms)===input||this._san(x,ms).replace(/[+#]/g,'')===input.replace(/[+#]/g,''));}else if(input&&input.from&&input.to){m=ms.find(x=>x.from===input.from&&x.to===input.to&&(!input.promotion||x.promotion===input.promotion));}if(!m)return null;const san=this._san(m,ms),before=copy(this.s);this.hist.push(before);this.sans.push(san);this.s=this._apply(m);this.positions.push(this.fen());return {...m,san};};
  Chess.prototype.undo=function(){if(!this.hist.length)return null;this.s=this.hist.pop();this.sans.pop();this.positions.pop();return true;};
  Chess.prototype.history=function(){return this.sans.slice();};
  Chess.prototype.in_check=function(){return this._check();};
  Chess.prototype.in_checkmate=function(){return this._check()&&this._legal().length===0;};
  Chess.prototype.in_stalemate=function(){return !this._check()&&this._legal().length===0;};
  Chess.prototype.in_draw=function(){return this.in_stalemate()||this.s.half>=100||this._insufficient()||this._repetition()>=3;};
  Chess.prototype.game_over=function(){return this.in_checkmate()||this.in_draw();};
  Chess.prototype._insufficient=function(){const ps=this.s.b.flat().filter(p=>p&&typeOf(p)!=='k');if(!ps.length)return true;if(ps.length===1&&['b','n'].includes(typeOf(ps[0])))return true;return false;};
  Chess.prototype._repetition=function(){const key=this.fen().split(' ').slice(0,4).join(' ');return this.positions.filter(f=>f.split(' ').slice(0,4).join(' ')===key).length;};
  root.Chess=Chess;
})(typeof window!=='undefined'?window:globalThis);
