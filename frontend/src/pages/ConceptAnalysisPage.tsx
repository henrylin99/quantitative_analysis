import BoardAnalysisPage from './BoardAnalysisPage'
import { PageShell } from '../components/qt/PageShell'

export default function ConceptAnalysisPage() {
  return (
    <PageShell
      title="概念分析"
      subtitle="同花顺概念板块实时涨跌排行 · 60s 自动刷新 · 点击板块查看成分股"
    >
      <BoardAnalysisPage tag="cn_concept" shell={false} />
    </PageShell>
  )
}