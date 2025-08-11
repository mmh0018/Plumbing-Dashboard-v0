import React, { useEffect, useState, useMemo } from 'react'
import Papa from 'papaparse'
import { LineChart, Line, AreaChart, Area, BarChart, Bar, XAxis, YAxis, Tooltip, Legend, ResponsiveContainer, CartesianGrid } from 'recharts'

const CSV_ACTUAL = '/actual.csv'
const CSV_BUDGET = '/budget.csv'

// Helper: parse CSV from url
const fetchCSV = (url) => new Promise((resolve, reject) => {
  Papa.parse(url, { download: true, header: true, dynamicTyping: true, complete: (r) => resolve(r.data), error: (e) => reject(e) })
})

// Utility: combine datasets based on Month and suffixes _Actual/_Budget if present
function combineDatasets(actualRows, budgetRows) {
  // Normalize months to first three letters
  const keyFrom = row => (row.Month || row.month || '').toString().slice(0,3)
  const map = {}
  actualRows.forEach(r => { const k = keyFrom(r); if(!map[k]) map[k] = {}; map[k] = {...map[k], ...Object.fromEntries(Object.entries(r).map(([a,b])=>[a.endsWith('_Actual')?a:a+'_Actual', b]))} })
  budgetRows.forEach(r => { const k = keyFrom(r); if(!map[k]) map[k] = {}; map[k] = {...map[k], ...Object.fromEntries(Object.entries(r).map(([a,b])=>[a.endsWith('_Budget')?a:a+'_Budget', b]))} })
  // Create ordered months from actual then budget fallbacks
  const months = Object.keys(map)
  months.sort((a,b)=>a.localeCompare(b))
  const rows = months.map(m => {
    const combined = { Month: m }
    const keys = new Set()
    Object.keys(map[m]).forEach(k => {
      // strip suffix to base
      const base = k.replace(/_Actual$|_Budget$/,'')
      keys.add(base)
    })
    keys.forEach(base => {
      combined[base + '_Actual'] = map[m][base + '_Actual'] ?? null
      combined[base + '_Budget'] = map[m][base + '_Budget'] ?? null
    })
    return combined
  })
  return rows
}

// Derived metric calculations per row
function deriveMetrics(row) {
  const result = { ...row }
  const get = (k) => Number(result[k] ?? result[k+'_Actual'] ?? result[k+'_Budget'] ?? 0)
  // Revenue and COGS
  const revenue = get('Revenue') || get('MRR')*12 || 0
  const cogs = get('COGS') || 0
  const sales = get('Sales & Marketing') || get('Sales & Marketing_Actual') || 0
  const rnd = get('R&D') || 0
  const ga = get('G&A') || 0
  const opEx = sales + rnd + ga
  const ebitda = revenue - cogs - opEx
  const gross_margin_pct = revenue ? (1 - (cogs / revenue)) : null
  const ebitda_margin = revenue ? (ebitda / revenue) : null
  // YoY Growth and Rule of 40 require series-level context; will be computed later
  result['OpEx_Actual'] = opEx
  result['EBITDA_Actual'] = ebitda
  result['Gross Margin %_Actual'] = gross_margin_pct
  result['EBITDA Margin_Actual'] = ebitda_margin
  return result
}

function formatCurrency(n){ if(n==null) return '-'; return '$' + Number(n).toLocaleString(undefined, {maximumFractionDigits:0}) }
function formatPct(n){ if(n==null) return '-'; return (n*100).toFixed(1) + '%' }

export default function App(){
  const [actual, setActual] = useState(null)
  const [budget, setBudget] = useState(null)
  const [combined, setCombined] = useState([])

  useEffect(()=>{ fetchCSV(CSV_ACTUAL).then(setActual).catch(e=>console.error(e)) },[])
  useEffect(()=>{ fetchCSV(CSV_BUDGET).then(setBudget).catch(e=>console.error(e)) },[])

  useEffect(()=>{
    if(!actual || !budget) return
    const comb = combineDatasets(actual, budget)
    // derive metrics for each row
    const derived = comb.map(r => deriveMetrics(r))
    setCombined(derived)
  }, [actual, budget])

  const latest = combined[combined.length-1] || {}

  // KPIs to show (subset)
  const kpis = ['Revenue','Gross Margin %','EBITDA','EBITDA Margin','MRR','CAC','LTV']

  // variance table
  const varianceRows = combined.map(r => {
    const baseKeys = Object.keys(r).filter(k => /_Actual$/.test(k)).map(k => k.replace(/_Actual$/,''))
    const out = {}
    baseKeys.forEach(b => {
      const a = Number(r[b + '_Actual'] ?? 0)
      const bud = Number(r[b + '_Budget'] ?? 0)
      const diff = a - bud
      const pct = bud ? diff / Math.abs(bud) : null
      out[b] = { Actual: a, Budget: bud, Diff: diff, Pct: pct, Month: r.Month }
    })
    return out
  })

  return (
    <div className="p-6 min-h-screen">
      <header className="mb-6">
        <h1 className="text-3xl font-bold">Plumbing Financial Dashboard</h1>
        <p className="text-sm text-gray-300">Actual vs Budget — month comparison</p>
      </header>

      <section className="grid grid-cols-1 md:grid-cols-3 gap-4 mb-6">
        {kpis.map(k=>{
          const a = latest[k + '_Actual']
          const b = latest[k + '_Budget']
          const better = (a!=null && b!=null) ? (a >= b) : true
          return (
            <div key={k} className="bg-gray-800 rounded-xl p-4 shadow-md">
              <div className="flex justify-between items-start">
                <div>
                  <div className="text-sm text-gray-300">{k}</div>
                  <div className="text-2xl font-semibold">{k.includes('%')||k.includes('Margin') ? formatPct(a) : formatCurrency(a)}</div>
                </div>
                <div className={`ml-4 text-sm font-medium ${better ? 'text-green-400' : 'text-red-400'}`}>
                  {a!=null && b!=null ? (better ? '▲ Ahead' : '▼ Behind') : ''}
                </div>
              </div>
              <div style={{height:40}} className="mt-3">
                {/* small sparkline */}
                {combined.length>0 && (
                  <ResponsiveContainer width="100%" height={40}>
                    <LineChart data={combined.map((row,i)=>({x:i,y: Number(row[k + '_Actual']||0)}))}>
                      <Line type="monotone" dataKey="y" stroke="#34d399" dot={false} strokeWidth={2} />
                    </LineChart>
                  </ResponsiveContainer>
                )}
              </div>
            </div>
          )
        })}
      </section>

      <section className="grid grid-cols-1 lg:grid-cols-2 gap-6 mb-6">
        <div className="bg-gray-800 rounded-xl p-4 shadow-md">
          <h3 className="font-semibold mb-2">MRR Trend (Actual vs Budget)</h3>
          <div style={{height:260}}>
            <ResponsiveContainer width="100%" height="100%">
              <LineChart data={combined}>
                <CartesianGrid strokeDasharray="3 3" />
                <XAxis dataKey="Month" />
                <YAxis />
                <Tooltip />
                <Legend />
                <Line type="monotone" dataKey="MRR_Actual" stroke="#60a5fa" />
                <Line type="monotone" dataKey="MRR_Budget" stroke="#f97316" />
              </LineChart>
            </ResponsiveContainer>
          </div>
        </div>

        <div className="bg-gray-800 rounded-xl p-4 shadow-md">
          <h3 className="font-semibold mb-2">Revenue vs OpEx (Actual)</h3>
          <div style={{height:260}}>
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={combined}>
                <CartesianGrid strokeDasharray="3 3" />
                <XAxis dataKey="Month" />
                <YAxis />
                <Tooltip />
                <Legend />
                <Bar dataKey="Revenue_Actual" name="Revenue" />
                <Bar dataKey="OpEx_Actual" name="OpEx" />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>

        <div className="bg-gray-800 rounded-xl p-4 shadow-md">
          <h3 className="font-semibold mb-2">Gross Margin % (Actual)</h3>
          <div style={{height:260}}>
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart data={combined}>
                <CartesianGrid strokeDasharray="3 3" />
                <XAxis dataKey="Month" />
                <YAxis />
                <Tooltip formatter={(v)=> (v==null?'-':(v*100).toFixed(1)+'%')} />
                <Area type="monotone" dataKey="Gross Margin %_Actual" />
              </AreaChart>
            </ResponsiveContainer>
          </div>
        </div>

        <div className="bg-gray-800 rounded-xl p-4 shadow-md">
          <h3 className="font-semibold mb-2">CAC vs LTV</h3>
          <div style={{height:260}}>
            <ResponsiveContainer width="100%" height="100%">
              <LineChart data={combined}>
                <CartesianGrid strokeDasharray="3 3" />
                <XAxis dataKey="Month" />
                <YAxis />
                <Tooltip />
                <Legend />
                <Line type="monotone" dataKey="CAC_Actual" />
                <Line type="monotone" dataKey="LTV_Actual" />
              </LineChart>
            </ResponsiveContainer>
          </div>
        </div>

        <div className="bg-gray-800 rounded-xl p-4 shadow-md col-span-1 lg:col-span-2">
          <h3 className="font-semibold mb-2">EBITDA & EBITDA Margin</h3>
          <div style={{height:300}}>
            <ResponsiveContainer width="100%" height="100%">
              <LineChart data={combined}>
                <CartesianGrid strokeDasharray="3 3" />
                <XAxis dataKey="Month" />
                <YAxis yAxisId="left" />
                <YAxis yAxisId="right" orientation="right" tickFormatter={(v)=> (v*100).toFixed(0)+'%'} />
                <Tooltip />
                <Legend />
                <Line yAxisId="left" type="monotone" dataKey="EBITDA_Actual" stroke="#34d399" />
                <Line yAxisId="right" type="monotone" dataKey="EBITDA Margin_Actual" stroke="#60a5fa" />
              </LineChart>
            </ResponsiveContainer>
          </div>
        </div>
      </section>

      <section className="bg-gray-800 rounded-xl p-4 shadow-md">
        <h3 className="font-semibold mb-2">Budget vs Actual Variance (Latest Month)</h3>
        <div className="overflow-auto">
          <table className="min-w-full table-auto text-left">
            <thead>
              <tr className="text-sm text-gray-300">
                <th className="px-2 py-2">Metric</th>
                <th className="px-2 py-2">Actual</th>
                <th className="px-2 py-2">Budget</th>
                <th className="px-2 py-2">Diff</th>
                <th className="px-2 py-2">%</th>
              </tr>
            </thead>
            <tbody>
              {Object.keys(latest).filter(k=>/_Actual$/.test(k)).map(k=>{
                const base = k.replace(/_Actual$/,'')
                const a = latest[base + '_Actual'] ?? 0
                const b = latest[base + '_Budget'] ?? 0
                const diff = (a - b)
                const pct = b ? diff / Math.abs(b) : null
                const good = diff >= 0
                return (
                  <tr key={base} className="align-top border-t border-gray-700">
                    <td className="px-2 py-2 text-sm">{base}</td>
                    <td className="px-2 py-2 font-medium">{typeof a==='number' ? formatCurrency(a): a}</td>
                    <td className="px-2 py-2">{typeof b==='number' ? formatCurrency(b): b}</td>
                    <td className={`px-2 py-2 font-medium ${good ? 'text-green-400' : 'text-red-400'}`}>{typeof diff==='number' ? formatCurrency(diff): diff}</td>
                    <td className={`px-2 py-2 ${good ? 'text-green-400' : 'text-red-400'}`}>{pct==null?'-':(pct*100).toFixed(1)+'%'}</td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
      </section>

    </div>
  )
}
