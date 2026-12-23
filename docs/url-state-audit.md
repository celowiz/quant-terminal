# Estado da tela na URL (links compartilháveis)

Objetivo: o link da barra de endereço (ou "Copiar link" no menu de compartilhar) reproduz exatamente a configuração da tela para quem abrir.

## Convenção

- **A URL é a fonte da verdade.** No carregamento, um parâmetro válido vence; sem parâmetro, vale a preferência salva no navegador (quando existe, ex.: painel do CAL, Auto do EWAVE, carteira do PORT) e depois o padrão.
- **Sem recarregar e sem poluir o histórico:** mudanças gravam com `history.replaceState`; `basePath` e barra final continuam os do export estático.
- **Links curtos:** parâmetros iguais ao padrão são omitidos. Só ações do usuário gravam (valores derivados automaticamente, como os pares sugeridos do COMP, ficam fora).
- **Robusto:** parâmetros desconhecidos são preservados; valores inválidos são ignorados (cai no padrão), nunca quebram a tela.
- **Formatos:** datas `AAAA-MM-DD`; janelas `início..fim`; listas separadas por vírgula; liga/desliga `1`/`0`; registros `chave:valor,…`; vencimentos de opções pela data (estável entre dias), não pelo índice.
- **Chaves comuns:** `p` período · `b` barras/frequência · `t` aba (índice a partir de 0) · `vs` ativo comparado/benchmark · `y` anos · `m` modo/mercado · `s` ordenação · `sel` item selecionado · `w` janela de datas · `c` comparação/lista.

## Implementação

- `src/lib/urlState.mjs` (puro, testado em `urlState.test.mjs`): codecs `oneOf`, `numOf`, `int`, `num`, `bool`, `text`, `date`, `range`, `list`, `opt`, `flags`, `rec`; `decodeParam`, `encodeParam` (omite o padrão), `mergeSearch`.
- `src/hooks/useUrlState.ts`: `useUrlState(chave, padrão, codec, { store? })` → `[valor, set, setSilencioso]`, com leitura antes da 1ª pintura; `writeUrlParams` / `readUrlParam` para telas com estado interdependente (GP/GPL/GPC, RRG, EWAVE, PORT).

## Auditoria por função

Antes: 1 função com estado completo no link (LP) e 2 parciais (RRG: mercado/universo; CAL: modo post). Depois: 87 de 92 com todo o estado de controles no link. Sem controles: BTMM, CN, DY, SPLIT. Fora de propósito: ALERT (alertas pessoais do navegador).

Estado puramente visual e momentâneo (hover, tooltips, "ver mais", gavetas e modais abertos, linhas expandidas) não vai para o link.

| Função | Rota | Estado controlável | Na URL antes? | Chaves (agora) |
|---|---|---|---|---|
| GP / GPL / GPC | /gp/[t]/ · /gpl/[t]/ · /gpc/[t]/ | período ou datas, barras, volume, médias, Heikin-Ashi, Bollinger, perfil de volume, eventos | n | `p` 1M…MAX · `w` início..fim (datas livres) · `b` d/w/m/q/y · `vol=0` · `ma` 50,200 (ou `-`) · `ha=1` `bb=1` `vp=1` `ev=1` |
| GIP | /gip/[t]/ | resolução, pregão, linha/candle, VWAP | n | `r` m1/m5 · `d` AAAA-MM-DD ou all · `k` line/candle · `vw=0` |
| GR | /gr/[t]/ | ativo comparado, período | n | `vs` · `p` |
| MACD | /macd/[t]/ | período, rápida/lenta/sinal | n | `p` · `m` 12,26,9 |
| RSI | /rsi/[t]/ | período, janela, níveis | n | `p` · `n` · `ob` · `os` |
| DIDI | /didi/[t]/ | período, barras, parâmetros Didi | n | `p` · `b` d/w/m · `d` c,m,l |
| BACK | /back/[t]/ | estratégia, período, barras, modo, custo (bps), parâmetros | n | `s` sma/didi/rsi/mom · `p` 1A/2A/5A/MAX · `b` d/w · `m` long/ls · `c` bps · `k` p1,p2[,p3] |
| SEAG | /seag/[t]/ | anos, modo | n | `y` 3/5/10 · `m` lines/hla |
| SEAH | /seah/[t]/ | aba, semestre, período corrente | n | `t` · `h` H1/H2/ALL · `inc=1` |
| EWAVE | /ewave/[t]/ | barras, período, grau, subondas, alternativa, Auto, janela analisada, zoom | n | `b` d/w/m · `p` 1A/2A/5A/10A/MAX (padrão por barra: 2A/5A/10A) · `g` fine/normal/coarse · `sub=0` · `alt=1` · `auto=1` · `w` início..fim · `v` início..fim |
| RRG | /rrg/ | mercado, universo, benchmark, ativos, lookbacks, média, rastro, data, ocultos | parcial (m, u) | `m=us` · `u=stocks` · `b` · `s` lista · `r` · `mo` · `sma=1` · `tl` · `e` semanas atrás · `h` lista |
| CDIE | /cdie/ | aba, pontos | n | `t` · `pt=0` |
| GC | /gc/ | aba, curvas comparadas, Tesouro | n | `t` · `c` lista · `td` pre/ipca |
| WFI | /wfi/ | aba | n | `t` |
| BTMM | /btmm/ | — (sem controles) | — | — |
| DES | /des/[t]/ | aba (empresa, mercado, FII, ETF, BDR) | n | `t` |
| CN | /cn/[t]/ | — (sem controles) | — | — |
| CF | /cf/[t]/ | grupo, categoria, busca, ordenação | n | `g` · `c` · `q` · `s` date/cat |
| FUND | /fund/[t]/ | aba, periodicidade | n | `t` · `b` a/q |
| FA | /fa/[t]/ | demonstrativo, periodicidade, linha destacada, detalhe | n | `t` · `qt=1` · `sel` · `dt` |
| VAL | /val/[t]/ | múltiplo | n | `k` pe/pb/dy |
| DCF | /dcf/[t]/ | benchmark do β, base do FCL, premissas editadas | n | `vs` · `fcf` ltm/fy/avg3 · `ov` rf:…,beta:…,erp:…,kd:…,tax:…,g1:…,gT:… |
| RV | /rv/[t]/ | ação, métrica, escopo de pares | n | `cod` · `k` · `sc` sub/sec |
| HDS | /hds/[t]/ | aba | n | `t` |
| CAL | /cal/ | aba, semana, mês, empresa, painel | parcial (post) | `t` · `wk` segunda-feira · `mo` AAAA-MM · `sel` ticker · `pn=0` · `post=1` (já existia) |
| OMON | /omon/[t]/ | vencimento, faixa de strikes, lado | n | `e` data do vencimento · `n` · `sd` c/p |
| IVS | /ivs/[t]/ | mín. negócios, eixo X | n | `n` 1/5/20 · `x` m/K |
| OSA | /osa/[t]/ | vencimento, estrutura, pernas, quantidade, horizonte | n | `e` · `st` · `l` tipo:lado:qtd:strike:venc,… · `q` · `h` |
| ECON | /econ/ | série | n | `sel` |
| ECFC | /ecfc/ | indicador | n | `sel` |
| ECST | /ecst/ | série | n | `sel` |
| HP | /hp/[t]/ | barras, período | n | `b` · `p` |
| TRA | /tra/[t]/ | período | n | `p` |
| COMP | /comp/[t]/ | ativos comparados, período | n | `c` lista (só quando escolhida; pares automáticos ficam de fora) · `p` |
| DY | /dy/[t]/ | — (sem controles) | — | — |
| DVD | /dvd/[t]/ | aba | n | `t` |
| SPLIT | /split/[t]/ | — (sem controles) | — | — |
| BETA | /beta/[t]/ | benchmark, frequência, anos, aba | n | `vs` · `b` w/d · `y` · `t` |
| VOL | /vol/[t]/ | período | n | `p` |
| VCONE | /vcone/[t]/ | horizonte, estimador, janela ativa | n | `h` 2A/5A/10A/MAX · `e` cc/pk/gk · `w` 10/21/63/126/252 |
| HS | /hs/[t]/ | ativo comparado, modo, período | n | `vs` · `m` ratio/spread · `p` |
| HRA | /hra/[t]/ | variável X, frequência, período | n | `vs` · `b` · `p` |
| MRR | /mrr/[t]/ | aba, período | n | `t` · `p` |
| PORT | /port/ | carteira, rebalanceamento | n | `x` ATIVO:peso,… (vence a carteira salva no navegador) · `r` d/m/n |
| ALERT | /alert/ | alertas pessoais | n | não compartilhável de propósito: lista pessoal salva só no navegador |
| LP | /lp/ | layout e painéis | s (já existia) | `l` · `p` (inalterado) |
| WEI | /wei/ | índice selecionado | n | `sel` |
| HEAT | /heat/ | período | n | `p` |
| TOP | /top/ | período | n | `p` |
| MOST | /most/ | aba | n | `t` |
| MOV | /mov/ | índice, visão, líderes/retardatários | n | `i` · `v` sec,mg,cur · `ld` lead/lag |
| HMOV | /hmov/ | índice, período, datas, visão, líderes/retardatários | n | `i` · `p` · `w` início..fim · `v` · `ld` |
| EQS | /eqs/ | filtros, ordenação | n | `f` pe:10,dy:5,sector:…,q:… · `s` campo ou -campo |
| CORR | /corr/ | ações, janela, frequência, ordem, modo, par | n | `n` · `w` · `b` · `o` w/s/c · `cp=1` · `pr` A,B |
| ANB | /anb/ | periodicidade, classes, classe | n | `b` d/m · `m` all/exfi/one · `c` |
| NEWS | /news/ | fonte, busca | n | `src` · `q` |
| FX | /fx/ | aba, moeda | n | `t` · `c` |
| WCRS | /wcrs/ | base, período | n | `c` USD/BRL · `p` |
| GLCO | /glco/ | commodity | n | `sel` |
| FUEL | /fuel/ | combustível, região | n | `f` · `geo` |
| WIRP | /wirp/ | região, aba | n | `r` br/us · `t` |
| FOMC | /fomc/ | aba, filtro | n | `t` · `sh` up/all/past |
| WB | /wb/ | prazo, região, país | n | `tn` · `r` · `sel` |
| YAS | /yas/ | tipo, título, taxa, valor de face | n | `k` · `id` · `y` (só se diferente da taxa do título) · `fv` |
| ECO | /eco/ | país, importância, semana | n | `c` · `i` · `wk` |
| TAYL | /tayl/ | região, aba, premissas | n | `r` · `t` · `o` us.rstar:2,br.alpha:0.6,… |
| ECTR | /ectr/ | aba, fluxo, ano | n | `t` · `f` both/exp/imp · `y` |
| GMM | /gmm/ | métrica, ordenação | n | `m` · `s` |
| FXC | /fxc/ | modo, moeda destacada | n | `m` · `c` |
| FXFC | /fxfc/ | aba, moeda | n | `t` · `sel` |
| BEIR | /beir/ | comparação, período, prazo, modo | n | `c` · `p` · `tn` · `m` bei/dec |
| USMM | /usmm/ | período, série | n | `p` · `sel` |
| CBR | /cbr/ | mapa, banco, comparação, período, região | n | `m` · `sel` · `vs` · `p` · `r` |
| CRYP | /cryp/ | período, ordenação | n | `p` · `s` |
| DRSK | /drsk/ | setor, empresa | n | `sec` · `cod` |
| MEMB | /memb/ | período, ordenação, setor | n | `p` · `s` · `sec` |
| EVTS | /evts/[t]/ | tipos de evento, período | n | `k` R,F,D,S,N · `p` |
| OVME | /ovme/[t]/ | vencimento, série, parâmetros editados | n | `e` · `o` · `ov` S:…,K:…,days:…,r:…,q:…,vol:…,prem:…,call:t/f |
| COT | /cot/ | grupo, contrato, período, ordenação | n | `g` · `sel` · `p` · `s` |
| 13F | /13f/ | gestor, visão | n | `g` · `m` hold/cons |
| FIIM | /fiim/ | segmento, ordenação, fundo | n | `g` · `s` · `sel` |
| FNDS | /fnds/ | classe, ordenação, fundo | n | `c` · `s` · `sel` |
| BKS | /bks/ | ordenação, banco, segmento | n | `s` · `sel` · `g` |
| RESV | /resv/ | período | n | `p` |
| WEO | /weo/ | indicador, país, ordenação | n | `i` · `sel` · `s` |
| EUCV | /eucv/ | curva, comparação, histórico | n | `cv` · `c` · `p` |
| CDR | /cdr/ | lista, calendário | n | `m` · `cal` |
| INSD | /insd/ | aba, mês, empresa, lado, ticker | n | `t` · `mo` · `sel` · `sd` · `tk` |
| FWCV | /fwcv/ | curva | n | `m` BR/US/EU |
| VAR | /var/ | carteira, confiança, horizonte, janela, valor | n | `x` ATIVO:peso,… · `c` · `h` · `p` · `v` |
| FRNT | /frnt/ | carteira, janela, carteira escolhida | n | `x` · `p` · `k` ms/mv/eq |
| POPT | /popt/ | ativos (3–15), horizonte, modelo, taxa livre de risco, benchmark, painel inferior | n | `t` · `p` 1A/2A/3A/5A · `m` ms/mv/rp/eq · `rf` · `bm` · `v` perf/corr |
| BTST | /btst/ | ativo, regra, parâmetros, custo, período, caixa | n | `a` · `r` sma/mom · `f` · `s` · `lb` · `bp` · `p` · `cx` cdi/zero |
| SVOL | /svol/ | ativo selecionado | n | `sel` |

## Exemplos

- `/ewave/EWZ/?b=w&w=2022-07-01..2026-10-30` — EWAVE 5A semanal com a janela analisada fixa
- `/gpc/PETR4.SA/?p=5A&b=w&ma=50&bb=1` — candles semanais de 5 anos, média de 50 e Bollinger
- `/rrg/?m=us&u=stocks&tl=4&sma=1` — RRG de ações dos EUA, rastro de 4 semanas, média simples
- `/hmov/?p=CUSTOM&w=2026-01-02..2026-06-30&v=sec` — contribuição ao índice no 1º semestre, por setor
