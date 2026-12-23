const express = require('express');
const {
  optionalAuth,
  getAssistantMetaController,
  chatController
} = require('../controllers/assistantController');

const router = express.Router();

router.get('/info', optionalAuth, getAssistantMetaController);
router.post('/chat', optionalAuth, chatController);

module.exports = router;
