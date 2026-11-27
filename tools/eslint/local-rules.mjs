const directivePattern = /eslint-disable|@ts-(?:ignore|expect-error)|prettier-|globals|istanbul/;
const legalNoticePattern = /^(?:SPDX-License-Identifier:\s+\S+|Adapted from .+|Copied from .+|[\w.-]+\/[\w.-]+\s+.+\bat|[a-f0-9]{7,40}(?:\s+\([A-Z0-9.-]+\))?\.?|License and (?:per-file )?provenance:\s+\S+\.?)$/i;

/* The structured logger is the single approved console sink; other source files cannot log directly. */

const noDisallowedComments = {
  meta: { type: 'problem', schema: [], messages: { disallowed: 'Comment violates the repository comment policy.' } },
  create: (context) => {
    const sourceCode = context.sourceCode;
    const extension = context.filename.split('.').at(-1);
    const isTypeScript = extension === 'ts' || extension === 'tsx';
    const isTsx = extension === 'tsx';
    const functionDocumentation = new Set();
    const captureDocumentation = (node) => {
      const target = node.parent?.type === 'ExportNamedDeclaration' || node.parent?.type === 'ExportDefaultDeclaration'
        ? node.parent
        : node;
      for (const comment of sourceCode.getCommentsBefore(target)) {
        if (comment.value.trim().startsWith('*')) functionDocumentation.add(comment);
      }
    };
    return {
      FunctionDeclaration: captureDocumentation,
      VariableDeclaration: (node) => {
        if (node.declarations.some(({ init }) => init?.type === 'ArrowFunctionExpression' || init?.type === 'FunctionExpression')) {
          captureDocumentation(node);
        }
      },
      'Program:exit': () => {
        for (const comment of sourceCode.getAllComments()) {
          const value = comment.value.trim();
          if (directivePattern.test(value) || legalNoticePattern.test(value)) continue;
          if (!isTypeScript && comment.type === 'Block') continue;
          if (isTsx || !isTypeScript || comment.type !== 'Block' || !value.startsWith('*') || !functionDocumentation.has(comment)) {
            context.report({ loc: comment.loc, messageId: 'disallowed' });
          }
        }
      },
    };
  },
};

const requireSpdxForProvenance = {
  meta: { type: 'problem', schema: [], messages: { missing: 'Adapted source requires SPDX, upstream, commit, and per-file notice provenance.' } },
  create: (context) => ({
    Program: (program) => {
      const comments = context.sourceCode.getAllComments();
      const commentText = comments.map(({ value }) => value).join('\n');
      const hasProvenance = /adapted from|copied from/i.test(commentText);
      const hasSpdx = /SPDX-License-Identifier:/i.test(commentText);
      const hasCommit = /\bat\s+[a-f0-9]{7,40}\b/i.test(commentText);
      const hasPerFileNotice = /License and (?:per-file )?provenance:\s+licenses\/third-party\/\S+/i.test(commentText);
      if (hasProvenance && !(hasSpdx && hasCommit && hasPerFileNotice)) {
        context.report({ node: program, messageId: 'missing' });
      }
    },
  }),
};

export default {
  rules: {
    'comment-policy': noDisallowedComments,
    'require-spdx-for-provenance': requireSpdxForProvenance,
  },
};
