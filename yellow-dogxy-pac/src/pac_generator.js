const U2 = require('uglify-js');
const Profiles = require('./profiles');

// PacGenerator is used like a singleton class instance.
module.exports = {
  ascii(str) {
    return str.replace(/[\u0080-\uffff]/g, function(char) {
      const hex = char.charCodeAt(0).toString(16);
      let result = '\\u';
      for (let _ = hex.length, asc = hex.length <= 4; asc ? _ < 4 : _ > 4; asc ? _++ : _--) { result += '0'; }
      result += hex;
      return result;
    });
  },

  compress(ast) {
    ast.figure_out_scope();
    const compressor = U2.Compressor({warnings: false, keep_fargs: true},
      {if_return: false});
    const compressed_ast = ast.transform(compressor);
    compressed_ast.figure_out_scope();
    compressed_ast.compute_char_frequency();
    compressed_ast.mangle_names();
    return compressed_ast;
  },

  script(options, profile, args) {
    if (typeof profile === 'string') {
      profile = Profiles.byName(profile, options);
    }
    const refs = Profiles.allReferenceSet(profile, options,
      {profileNotFound: args?.profileNotFound});

    const profiles = new U2.AST_Object({properties:
      (() => {
      const result = [];
      for (var key in refs) {
        var name = refs[key];
        if (key !== '+direct') {
          var p = (typeof profile === 'object') && (profile.name === name) ?
            profile
          :
            Profiles.byName(name, options);
          if ((p == null)) {
            p = Profiles.profileNotFound(name, args?.profileNotFound);
          }
          result.push(new U2.AST_ObjectKeyVal({key, value: Profiles.compile(p)}));
        }
      }
      return result;
    })()
    });

    const factory = new U2.AST_Function({
      argnames: [
        new U2.AST_SymbolFunarg({name: 'init'}),
        new U2.AST_SymbolFunarg({name: 'profiles'})
      ],
      body: [new U2.AST_Return({value: new U2.AST_Function({
        argnames: [
          new U2.AST_SymbolFunarg({name: 'url'}),
          new U2.AST_SymbolFunarg({name: 'host'})
        ],
        body: [
          new U2.AST_Directive({value: 'use strict'}),
          new U2.AST_Var({definitions: [
            new U2.AST_VarDef({name: new U2.AST_SymbolVar({name: 'result'}), value:
              new U2.AST_SymbolRef({name: 'init'})
            }),
            new U2.AST_VarDef({name: new U2.AST_SymbolVar({name: 'scheme'}), value:
              new U2.AST_Call({
                expression: new U2.AST_Dot({
                  expression: new U2.AST_SymbolRef({name: 'url'}),
                  property: 'substr'
                }),
                args: [
                  new U2.AST_Number({value: 0}),
                  new U2.AST_Call({
                    expression: new U2.AST_Dot({
                      expression: new U2.AST_SymbolRef({name: 'url'}),
                      property: 'indexOf'
                    }),
                    args: [new U2.AST_String({value: ':'})]
                  })
                ]
              })
            })
          ]}),
          new U2.AST_Do({
            body: new U2.AST_BlockStatement({body: [
              new U2.AST_SimpleStatement({body: new U2.AST_Assign({
                left: new U2.AST_SymbolRef({name: 'result'}),
                operator: '=',
                right: new U2.AST_Sub({
                  expression: new U2.AST_SymbolRef({name: 'profiles'}),
                  property: new U2.AST_SymbolRef({name: 'result'})
                })
              })
              }),
              new U2.AST_If({
                condition: new U2.AST_Binary({
                  left: new U2.AST_UnaryPrefix({
                    operator: 'typeof',
                    expression: new U2.AST_SymbolRef({name: 'result'})
                  }),
                  operator: '===',
                  right: new U2.AST_String({value: 'function'})
                }),
                body: new U2.AST_SimpleStatement({body: new U2.AST_Assign({
                  left: new U2.AST_SymbolRef({name: 'result'}),
                  operator: '=',
                  right: new U2.AST_Call({
                    expression: new U2.AST_SymbolRef({name: 'result'}),
                    args: [
                      new U2.AST_SymbolRef({name: 'url'}),
                      new U2.AST_SymbolRef({name: 'host'}),
                      new U2.AST_SymbolRef({name: 'scheme'})
                    ]
                  })
                })})
              })
            ]}),
            condition: new U2.AST_Binary({
              left: new U2.AST_Binary({
                left: new U2.AST_UnaryPrefix({
                  operator: 'typeof',
                  expression: new U2.AST_SymbolRef({name: 'result'})
                }),
                operator: '!==',
                right: new U2.AST_String({value: 'string'})
              }),
              operator: '||',
              right: new U2.AST_Binary({
                left: new U2.AST_Call({
                  expression: new U2.AST_Dot({
                    expression: new U2.AST_SymbolRef({name: 'result'}),
                    property: 'charCodeAt'
                  }),
                  args: [new U2.AST_Number({value: 0})]
                }),
                operator: '===',
                right: new U2.AST_Number({value: '+'.charCodeAt(0)})
              })
            })
          }),
          new U2.AST_Return({value: new U2.AST_SymbolRef({name: 'result'})})
        ]
      })
      })]
    });
    return new U2.AST_Toplevel({body: [new U2.AST_Var({definitions: [
      new U2.AST_VarDef({
        name: new U2.AST_SymbolVar({name: 'FindProxyForURL'}),
        value: new U2.AST_Call({
          expression: factory,
          args: [
            Profiles.profileResult(profile.name),
            profiles
          ]
        })
      })
    ]})]});
  }
};
