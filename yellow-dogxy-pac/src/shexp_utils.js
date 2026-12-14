module.exports = (exports = {
  regExpMetaChars: (function() {
    const chars = '\\[\^$.|?*+(){}/';
    const set = {};
    for (let i = 0, end = chars.length, asc = 0 <= end; asc ? i < end : i > end; asc ? i++ : i--) {
      set[chars.charCodeAt(i)] = true;
    }
    return set;
  })(),
  escapeSlash(pattern) {
    const charCodeSlash = 47; // /
    const charCodeBackSlash = 92; // \
    let escaped = false;
    let start = 0;
    let result = '';
    for (let i = 0, end = pattern.length, asc = 0 <= end; asc ? i < end : i > end; asc ? i++ : i--) {
      var code = pattern.charCodeAt(i);
      if ((code === charCodeSlash) && !escaped) {
        result += pattern.substring(start, i);
        result += '\\';
        start = i;
      }
      escaped = ((code === charCodeBackSlash) && !escaped);
    }
    return result += pattern.substr(start);
  },
  shExp2RegExp(pattern, options) {
    const trimAsterisk = options?.trimAsterisk || false;
    let start = 0;
    let end = pattern.length;
    const charCodeAsterisk = 42; // '*'
    const charCodeQuestion = 63; // '?'
    if (trimAsterisk) {
      while ((start < end) && (pattern.charCodeAt(start) === charCodeAsterisk)) {
        start++;
      }
      while ((start < end) && (pattern.charCodeAt(end - 1) === charCodeAsterisk)) {
        end--;
      }
      if (((end - start) === 1) && (pattern.charCodeAt(start) === charCodeAsterisk)) {
        return '';
      }
    }
    let regex = '';
    if (start === 0) {
      regex += '^';
    }
    for (let i = start, end1 = end, asc = start <= end1; asc ? i < end1 : i > end1; asc ? i++ : i--) {
      var code = pattern.charCodeAt(i);
      switch (code) {
        case charCodeAsterisk: regex += '.*'; break;
        case charCodeQuestion: regex += '.'; break;
        default:
          if (exports.regExpMetaChars[code] >= 0) {
            regex += '\\';
          }
          regex += pattern[i];
      }
    }

    if (end === pattern.length) {
      regex += '$';
    }

    return regex;
  }
});
