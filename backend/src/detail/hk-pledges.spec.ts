import { parseHongKongPledges } from './hk-pledges';

it('extracts only official share security codes with matching position quantities', () => {
  const row = (codes: string, amounts: string, id: string) => `<tr>
    <td><a href="NSForm2.aspx?fn=${id}&amp;sc=09988">${id}</a></td>
    <td>JPMorgan Chase &amp; Co.</td><td>${codes}</td><td>${amounts}</td>
    <td></td><td></td><td></td><td><a>13/01/2026</a></td>
  </tr>`;
  const html =
    row('<a>1104</a>(L)<br><a>15015</a>(S)', '18,419,832(L)<br>1,000(S)', 'CS01') +
    row('<a>1306</a>(L)<br><a>1304</a>(L)', '500(L)', 'CS02') +
    row('<a>12045</a>(L)', '900(L)', 'CS03');
  expect(parseHongKongPledges(html)).toEqual([
    expect.objectContaining({
      code: '1104',
      holder: 'JPMorgan Chase & Co.',
      shares: 18419832,
      date: '2026-01-13',
      url: 'https://di.hkex.com.hk/di/NSForm2.aspx?fn=CS01&sc=09988',
    }),
    expect.objectContaining({ code: '1306', shares: null }),
  ]);
});
