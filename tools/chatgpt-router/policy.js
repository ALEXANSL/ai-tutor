const MiaPolicy = (() => {
  function classify(input) {
    const text = input.trim().toLowerCase()
    if (!text) return null
    if (text.length > 5000 || /архітект|глибок|міграці|безпек|аудит|дослід|розсліду|доведи|architecture|deep research|security|migration|audit|root cause|prove\b/u.test(text)) {
      return { level: 'complex', models: ['Sol'], reason: 'Складний запит · Astra вручну' }
    }
    if (text.length <= 650 && !/\x60{3}|код|виправ помилк|рефактор|тест|сценар|розроб|проаналіз|debug|code|refactor|test|analy[sz]|implement/u.test(text)
        && /^(?:будь ласка[,\s]+|please\s+)?(?:привіт|вітаю|дякую|добрий день|переклади|підсумуй|скороти|перефразуй|виправ описки|відформатуй|hi|hello|thanks|translate|summari[sz]e|shorten|rephrase|format)(?:[^\p{L}\p{N}_]|$)/u.test(text)) {
      return { level: 'simple', models: ['Terra', 'Luna', 'Instant', 'Sol'], reason: 'Коротка задача' }
    }
    return { level: 'regular', models: ['Sol'], reason: 'Робоча задача' }
  }
  function identify(label) {
    const name = label.trim().replace(/\s+/g, ' ')
    const match = /^(?:ChatGPT )?(?:GPT[- ]?\d+(?:\.\d+)? )?(Terra|Luna|Sol|Instant|Astra)$/i.exec(name)
    return match && match[1][0].toUpperCase() + match[1].slice(1).toLowerCase()
  }
  return { classify, identify }
})()
if (typeof module !== 'undefined') module.exports = MiaPolicy

