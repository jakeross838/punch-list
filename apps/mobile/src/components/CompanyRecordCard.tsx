// A company's record, on its screen under Me: a score out of 100 from how fast it answers, whether it
// finishes when it said and whether the work was right the first time, then its damages and what it
// keeps getting wrong. It all comes from what the app kept: nobody types a grade.

import { backCharge, companyRecord, moneyText, REASON_LABELS, type Share } from '@punch/core';
import { useMemo } from 'react';
import { useData } from '@/data/api';
import { ListRow, ListSection } from '@/ui';

const NOT_ENOUGH = 'Not Enough Yet';
const said = (s: Share) => (s.percent === null ? NOT_ENOUGH : `${s.percent}%`);
const behind = (s: Share, what: string) => (s.of === 0 ? undefined : `${s.good} of ${s.of} ${what}`);

export function CompanyRecordCard({ companyId }: { companyId: string }) {
  const data = useData();
  const items = data.useAllItems();
  const history = data.useRecordHistory();
  const jobs = data.useJobs();
  const now = useMemo(() => new Date(), []);
  const r = useMemo(() => companyRecord(companyId, items, history, now), [companyId, items, history, now]);
  if (r.items === 0 && r.damages.length === 0) return null;
  const rate = (jobId: string) => jobs.find((j) => j.id === jobId)?.supervisionMonth;
  const charged = r.damages.reduce((n, i) => n + backCharge(i.damage!, rate(i.jobId)).total, 0);
  return (
    <>
      <ListSection header="Record" footer="From every job, out of what the app kept. Only our own team sees it." testID="company-record">
        <ListRow title="Score" value={r.score === null ? NOT_ENOUGH : `${r.score} of 100`} subtitle={`${r.finished} of ${r.items} items finished`} testID="record-score" />
        <ListRow title="Answers Within 3 Days" value={said(r.answers)} subtitle={behind(r.answers, 'items')} testID="record-answers" />
        <ListRow title="Finishes When They Said" value={said(r.onTime)} subtitle={behind(r.onTime, 'items with days')} testID="record-on-time" />
        <ListRow title="Right the First Time" value={said(r.rightFirstTime)} subtitle={behind(r.rightFirstTime, 'finished items')} testID="record-right" />
        <ListRow title="Damages" value={r.damages.length === 0 ? 'None' : charged > 0 ? moneyText(charged) : String(r.damages.length)} subtitle={r.damages.length > 0 ? `${r.damages.length} ${r.damages.length === 1 ? 'item' : 'items'}` : undefined} testID="record-damages" />
      </ListSection>
      {r.repeats.length > 0 ? (
        <ListSection header="Keeps Coming Up" testID="record-repeats">
          {r.repeats.slice(0, 5).map((x) => (
            <ListRow key={x.title} title={x.title} subtitle={x.reasons.map((y) => REASON_LABELS[y]).join(', ')} value={`${x.count} times`} />
          ))}
        </ListSection>
      ) : null}
    </>
  );
}
