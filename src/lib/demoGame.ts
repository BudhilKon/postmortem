import type { ExtractedGame } from '../types/chess';

// Paul Morphy vs. Duke Karl & Count Isouard, Paris Opera House, 1858 — iconic showcase game
export const OPERA_GAME_PGN = `[Event "Paris Opera Game"]
[Site "Paris, France"]
[Date "1858.11.02"]
[White "Paul Morphy"]
[Black "Duke Karl & Count Isouard"]
[Result "1-0"]
[WhiteElo "2650"]
[BlackElo "1800"]
[ECO "C41"]
[Opening "Philidor Defense"]
[TimeControl "600+0"]

1. e4 {[%clk 0:09:58]} e5 {[%clk 0:09:57]} 2. Nf3 {[%clk 0:09:55]} d6 {[%clk 0:09:51]}
3. d4 {[%clk 0:09:52]} Bg4 {[%clk 0:09:42]} 4. dxe5 {[%clk 0:09:46]} Bxf3 {[%clk 0:09:34]}
5. Qxf3 {[%clk 0:09:43]} dxe5 {[%clk 0:09:30]} 6. Bc4 {[%clk 0:09:38]} Nf6 {[%clk 0:09:20]}
7. Qb3 {[%clk 0:09:25]} Qe7 {[%clk 0:08:50]} 8. Nc3 {[%clk 0:09:14]} c6 {[%clk 0:08:30]}
9. Bg5 {[%clk 0:09:00]} b5 {[%clk 0:07:55]} 10. Nxb5 {[%clk 0:08:15]} cxb5 {[%clk 0:07:40]}
11. Bxb5+ {[%clk 0:08:10]} Nbd7 {[%clk 0:07:10]} 12. O-O-O {[%clk 0:07:58]} Rd8 {[%clk 0:06:15]}
13. Rxd7 {[%clk 0:07:20]} Rxd7 {[%clk 0:06:00]} 14. Rd1 {[%clk 0:07:12]} Qe6 {[%clk 0:05:10]}
15. Bxd7+ {[%clk 0:06:58]} Nxd7 {[%clk 0:04:55]} 16. Qb8+ {[%clk 0:06:45]} Nxb8 {[%clk 0:04:48]}
17. Rd8# {[%clk 0:06:42]} 1-0`;

// Kasparov vs Topalov, Wijk aan Zee 1999 ("Kasparov's Immortal")
export const IMMORTAL_GAME_PGN = `[Event "Hoogovens Group A"]
[Site "Wijk aan Zee, NED"]
[Date "1999.01.20"]
[White "Garry Kasparov"]
[Black "Veselin Topalov"]
[Result "1-0"]
[WhiteElo "2812"]
[BlackElo "2700"]
[ECO "B07"]
[Opening "Pirc Defense"]
[TimeControl "7200+0"]

1. e4 d6 2. d4 Nf6 3. Nc3 g6 4. Be3 Bg7 5. Qd2 c6 6. f3 b5 7. Nge2 Nbd7 8. Bh6 Bxh6 9. Qxh6 Bb7
10. a3 e5 11. O-O-O Qe7 12. Kb1 a6 13. Nc1 O-O-O 14. Nb3 exd4 15. Rxd4 c5 16. Rd1 Nb6 17. g3 Kb8
18. Na5 Ba8 19. Bh3 d5 20. Qf4+ Ka7 21. Rhe1 d4 22. Nd5 Nbxd5 23. exd5 Qd6 24. Rxd4 cxd4
25. Re7+ Kb6 26. Qxd4+ Kxa5 27. b4+ Ka4 28. Qc3 Qxd5 29. Ra7 Bb7 30. Rxb7 Qc4 31. Qxf6 Kxa3
32. Qxa6+ Kxb4 33. c3+ Kxc3 34. Qa1+ Kd2 35. Qb2+ Kd1 36. Bf1 Rd2 37. Rd7 Rxd7 38. Bxc4 bxc4
39. Qxh8 Rd3 40. Qa8 c3 41. Qa4+ Ke1 42. f4 f5 43. Kc1 Rd2 44. Qa7 1-0`;

export const SAMPLE_GAMES: ExtractedGame[] = [
  {
    id: 'demo:opera-1858',
    source: 'demo',
    pgn: OPERA_GAME_PGN,
    headers: {
      Event: 'Paris Opera Game',
      Site: 'Paris, France',
      Date: '1858.11.02',
      White: 'Paul Morphy',
      Black: 'Duke Karl & Count Isouard',
      WhiteElo: '2650',
      BlackElo: '1800',
      Result: '1-0',
      ECO: 'C41',
      Opening: 'Philidor Defense',
      TimeControl: '600+0',
    },
    whiteName: 'Paul Morphy',
    blackName: 'Duke Karl & Count Isouard',
    whiteRating: 2650,
    blackRating: 1800,
    result: '1-0',
    timeControl: '600+0',
    timeClass: 'rapid',
    date: '1858.11.02',
    eco: 'C41',
    openingName: 'Philidor Defense',
    extractedAt: Date.now(),
  },
  {
    id: 'demo:kasparov-1999',
    source: 'demo',
    pgn: IMMORTAL_GAME_PGN,
    headers: {
      Event: 'Hoogovens Group A',
      Site: 'Wijk aan Zee',
      Date: '1999.01.20',
      White: 'Garry Kasparov',
      Black: 'Veselin Topalov',
      WhiteElo: '2812',
      BlackElo: '2700',
      Result: '1-0',
      ECO: 'B07',
      Opening: 'Pirc Defense',
    },
    whiteName: 'Garry Kasparov',
    blackName: 'Veselin Topalov',
    whiteRating: 2812,
    blackRating: 2700,
    result: '1-0',
    timeClass: 'classical',
    date: '1999.01.20',
    eco: 'B07',
    openingName: 'Pirc Defense',
    extractedAt: Date.now(),
  },
];
