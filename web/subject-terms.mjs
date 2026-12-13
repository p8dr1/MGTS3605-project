// Shared by plan preview and Worker. A subject is a lookup key, never evidence.
export const subjectTerms = {
  margin:["边际贡献","单位边际贡献","贡献毛益","贡献边际","邊際貢獻","贡献毛利","contribution margin"],
  breakEven:["保本销量","保本销售量","保本点","盈亏平衡","盈亏平衡点","量本利分析","本量利分析","损益两平","損益兩平","保本分析","break-even point","break even point","cost volume profit"],
  lp:["线性规划","線性規劃","linear programming"],
  regression:["线性回归","最小二乘法","最小二乘回归","一元回归","線性迴歸","linear regression","least squares"],
  testing:["假设检验","假設檢定","原假设","零假设","备择假设","hypothesis testing","null hypothesis"],
  joins:["多表连接","表连接","内连接","外连接","左连接","右连接","关联查询","sql 连接","sql join","inner join","outer join","left join","right join"],
  grouping:["聚合函数","分组查询","sql 分组","group by","aggregate functions"],
  tokens:["中文分词","文本分词","分词","词元化","tokenization","word segmentation"],
  classification:["文本分类","文本分类器","朴素贝叶斯","text classification","naive bayes","supervised classification"],
};
export function subjectsFor(query) {
  const text=String(query).normalize("NFKC").toLowerCase().replace(/[‐‑–—]/g,"-").replace(/\s+/g," ");
  const found=[];
  for(const [id,aliases] of Object.entries(subjectTerms)) {
    if(id==="lp" && /非[线線]性|non[- ]?linear/.test(text))continue;
    if(id==="regression" && /非线性回归|non[- ]?linear regression/.test(text))continue;
    const hit=aliases.find(word=>text.includes(word));
    if(hit)found.push({id,at:text.indexOf(hit)});
  }
  return found.sort((a,b)=>a.at-b.at).slice(0,3).map(x=>x.id);
}
export function termHints(query) {
  return subjectsFor(query).map(id=>subjectTerms[id].find(t=>/^[a-z]/.test(t)));
}
