const chai = require('chai');
const should = chai.should();

describe('ShexpUtils', function() {
  const ShexpUtils = require('../src/shexp_utils');
  describe('#escapeSlash', function() {
    it('should escape all forward slashes', function() {
      const regex = ShexpUtils.escapeSlash('/test/');
      return regex.should.equal('\\/test\\/');
    });
    it('should not escape slashes that are already escaped', function() {
      const regex = ShexpUtils.escapeSlash('\\/test\\/');
      return regex.should.equal('\\/test\\/');
    });
    return it('should know the difference between escaped and unescaped slashes', function() {
      const regex = ShexpUtils.escapeSlash('\\\\/\\/test\\/');
      return regex.should.equal('\\\\\\/\\/test\\/');
    });
  });
  return describe('#shExp2RegExp', () => it('should escape regex meta chars and back slashes', function() {
    const regex = ShexpUtils.shExp2RegExp('this.is|a\\test+');
    return regex.should.equal('^this\\.is\\|a\\\\test\\+$');
  }));
});
