"""Synthetic Canvas CLI used only by the import and study calendar integration test."""
import json
from pathlib import Path
import os
import sys

root = Path(os.environ["DATA_DIR"])
op = sys.argv[1]
shift = (root/"change").exists()
docs = {"1":("统计学讲义.md","样本均值用于估计总体均值。\n\n余弦相似度衡量两个向量方向的一致性，可以用点积除以向量范数的乘积。"),
        "2":("未选择的参考.txt","这份课件未被勾选。"),"3":("课后作业.md","Q1. 说明如何计算样本均值。\n截止日期：2026年12月20日"),
        "4":("作业附件.txt","Q1. 如何计算余弦相似度？\n请比较两个向量的方向。")}
if (root/"new-files").exists():
    docs.update({
        "5": ("抽样分布.md", "抽样分布\n反复抽取相同大小的随机样本，样本均值的分布称为均值的抽样分布。"),
        "6": ("区间估计.md", "区间估计\n置信区间的宽度取决于样本容量、置信水平和样本的离散程度。")
    })
revision = (root/"revision").read_text().strip() if (root/"revision").exists() else ""
dates = {}
if revision:
    name, text = docs.pop("1")
    if revision == "overwrite":
        docs["1"] = (name, text.replace("样本均值", "样本中位", 1))
        dates["1"] = "2026-12-02"
    if revision == "reupload":
        docs["7"] = (name, "新版统计方法\n新版统计方法通过多次重复抽样估计统计量的标准误，并用于评估估计的不确定性。")
        dates["7"] = "2026-12-03"
    dates["2"] = "2026-12-02"
with (root/"calls").open("a") as f:print(op,file=f)
if op=="courses":
    result=[{"id":61,"name":"统计学","term":{"id":1,"name":"2026-2027 Fall","start_at":"2026-08-01","end_at":"2027-01-30"}}]
elif op=="files":
    result=[{"id":int(i),"display_name":name,"folder_id":101,"size":len(text.encode()),"updated_at":dates.get(i,"2026-12-01"),
             "html_url":"https://oc.sjtu.edu.cn/courses/61/files/"+i} for i,(name,text) in docs.items() if i!="4"]
elif op=="assignments":
    result=[{"id":20,"name":"向量练习","published":True,"description":'<a href="/courses/61/files/4">作业附件.txt</a>',
             "submission":{"workflow_state":"submitted" if shift else "unsubmitted"},
             "due_at":"2027-01-01T16:30:00Z" if shift else "2026-12-31T16:30:00Z"},
            {"id":21,"name":"阅读思考","description":"Q1. 如何估计总体均值？","due_at":None},
            {"id":22,"name":"往期作业","submission":{"workflow_state":"graded","attempt":1},"locked_for_user":True,"due_at":"2026-12-19T00:00:00Z","description":"隐藏题面"},
            {"id":23,"name":"草稿","published":False}]
elif op=="download":
    if sys.argv[3]=="4":assert sys.argv[-2:]==["--assignment","20"]
    Path(sys.argv[4]).write_bytes(docs[sys.argv[3]][1].encode("utf-8"));result={}
else:raise SystemExit(1)
print(json.dumps(result))
