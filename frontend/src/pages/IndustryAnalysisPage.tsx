import BoardAnalysisPage from './BoardAnalysisPage'
import { PageShell } from '../components/qt/PageShell'

export default function IndustryAnalysisPage() {
  return (
    <PageShell
      title="行业分析"
      subtitle="同花顺行业指数实时涨跌排行 · 60s 自动刷新 · 点击板块查看成分股"
    >
      <BoardAnalysisPage tag="industry" shell={false} />
    </PageShell>
  )
}