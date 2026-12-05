export function exerciseTask(mode:"independent"|"shared_original"){
  const diagram=mode==="shared_original"
    ? "必须共用提供的原图。图上已标数值和字母不得改动；优先逆向设问或换提问角度，只能改变未在图上固定的条件。严禁文字与原图矛盾，严禁编造不存在的新图。"
    : "只生成独立文字题，所有必要条件、原文和选项写在题干中，不依赖原图或新的图形。";
  const question=mode==="shared_original"?"引用共用原图的完整设问，明确写共用原图，保持原图已有标签和条件":"含全部必要条件、阅读材料和选项的独立文字题目";
  return diagram+'只生成一道针对指定薄弱点的近变式，禁止超纲。先独立求解核对条件，无法可靠生成就返回错误说明。返回严格 JSON：'+JSON.stringify({questionText:question,answerText:"参考答案，允许合理多解",analysis:"解析和检查方法",target:"训练目标与保持/改变的条件"})+'。这只是待家长核对配图与条件的草稿。';
}
