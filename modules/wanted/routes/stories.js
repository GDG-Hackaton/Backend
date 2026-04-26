import express from 'express';
import auth from '../middleware/auth';
import SuccessStory from '../models/SuccessStory';

const router = express.Router();

router.get('/', async (req, res) => {
  try {
    const stories = await SuccessStory.find({ status: 'published' })
      .populate('author', 'realName avatar')
      .sort({ createdAt: -1 })
      .limit(20);
    res.json({ stories });
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
});

// Create story
router.post('/', auth, async (req, res) => {
  try {
    const story = new SuccessStory({
      ...req.body,
      author: req.user.id
    });
    await story.save();
    res.status(201).json({ story });
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
});

// Like/Unlike story
router.post('/:id/like', auth, async (req, res) => {
  try {
    const story = await SuccessStory.findById(req.params.id);
    const likeIndex = story.likes.indexOf(req.user.id);
    
    if (likeIndex > -1) {
      story.likes.splice(likeIndex, 1);
    } else {
      story.likes.push(req.user.id);
    }
    
    await story.save();
    res.json({ likes: story.likes.length });
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
});

// Add comment
router.post('/:id/comment', auth, async (req, res) => {
  try {
    const story = await SuccessStory.findById(req.params.id);
    story.comments.push({
      user: req.user.id,
      text: req.body.text
    });
    await story.save();
    res.json({ comments: story.comments });
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
});

export default router
