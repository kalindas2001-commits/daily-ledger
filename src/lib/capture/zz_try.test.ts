import { parseMessage, parseText } from '@/lib/capture/parser';
import { analyzeSms } from '@/lib/capture/sms';
const samples = [
 "*135*TxId:32207587761*S*You have cashed in 500 RWF to Rongin UWIZEYIMANA (250784127407) at 2026-11-26 20:38:09. Sender note: . Balance: 11741 RWF. *RW#",
 "Msg:207:Transaction number R261204.0511.230002 to recharge 700 RWF from 735802128 is successful.Your new balance is 799.16 RWF.",
 "*165*S*5000 RWF transferred to Jean BOSCO (250788123456) from 36521838 at 2026-12-01 12:00:05 . Fee was: 100 RWF. New balance: 12345 RWF. Kugura ama inite cg interineti kuri MoMo, Kanda *182*2*1# .*EN#",
 "You have received 25000 RWF from Aline MUKAMANA (*********123) on your mobile money account at 2026-12-02 09:15:44. Message from sender: . Your new balance:37345 RWF. Financial Transaction Id: 19283746551.",
 "TxId: 19283746999. Your payment of 2,000 RWF to SIMBA SUPERMARKET 12345 has been completed at 2026-12-03 18:22:10. Your new balance: 35,345 RWF. Fee was 0 RWF.",
 "*164*S*Y'ello,A transaction of 1000 RWF by MTN Bundles on your MOMO account was successfully completed at 2026-12-03 19:00:01. Message from debit receiver: . Your new balance:34345 RWF. Fee was 0 RWF. Financial Transaction Id: 19283747000. External Transaction Id: 55.*EN#",
 "TID:MP261204.1010.A12345. You have received RWF 5,000 from EMMANUEL 0733123456 on 04/12/2026 10:10. Bal RWF 6,000. Airtel Money",
 "BK: Your account 1001****25 has been debited with RWF 10,000 on 19-Oct-2026 15:00. Ref: FT26292ABC. Balance RWF 90,000",
 "Printed on \nOct 19 2026   15:09 \nTRANSFER RECEIPT \nDebit acc. number   100190468725/   RWF \nAmount   RWF 10,000 \nTransfer type   Local transfer \nTransaction date   Oct 19 2026   15:00 \nBeneficiary bank   Bank of Kigali \nTransaction ID   202610EIEFGZIWNF \nTransfer status   Completed",
 "MTN offer: win RWF 25,000! Subscribe now.", "Your MoMo balance is 5000 RWF.", "Gura 1GB kuri 500 RWF kanda *345#",
];
it('prints', () => { for (const s of samples) { const r = parseMessage(s); const k = analyzeSms({ id:'1', sender:'M-Money', receivedAt: Date.now(), body: s }).kind; console.log(JSON.stringify({ k, p: r.provider, a: r.amount_minor, d: r.direction, t: r.treatment, on: r.occurred_on, at: r.occurred_time, ref: r.reference, c: r.field_confidence.clarity, who: r.field_confidence.counterparty, ph: r.field_confidence.counterparty_phone, cat: r.category, fee: r.field_confidence.fee })); } console.log(parseText(samples.slice(2,5).join('\n')).length); });
