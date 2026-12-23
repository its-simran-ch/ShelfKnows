import { useState, useEffect, useRef } from 'react'
import homeVideo from '../../video/home.mp4'
import homeMobileVideo from '../../video/home-mobile.mp4'
import { articlesData } from './data/articles'
import { supabase } from './lib/supabase'

// Use same-origin /api proxy via vercel.json in production to avoid CORS issues
const API_BASE_URL = import.meta.env.DEV ? (import.meta.env.VITE_API_URL || 'http://localhost:8000').replace(/\/+$/, '') : ''

const COMMUNITY_GENRES = [
  'Fiction & Drama',
  'Self-Help & Personal Growth',
  'Philosophy & Spirituality',
  'Mystery & Thriller',
  'Sci-Fi & Fantasy',
  'Romance & Relationships',
  'Biography & Memoir',
  'Business, Finance & Tech',
  'History, Politics & Society',
  'Poetry & Essays',
  'Other'
]

const READING_ROOM_CATEGORIES = [
  'Book Reflections & Reviews',
  'Reading Habits & Psychology',
  'Author Deep Dives & Stories',
  'Books That Changed My Life',
  'The Reading Life & Philosophy',
  'Curated Lists & Reading Guides',
  'Science, Mind & Wellness',
  'Ideas, Society & Culture'
]

const getCommentThreads = (comments = []) => {
  const topLevel = []
  const repliesByParent = {}

  if (!Array.isArray(comments)) return { topLevel, repliesByParent }

  const commentIds = new Set(comments.filter(Boolean).map((c) => c.id))

  comments.forEach((c) => {
    if (!c) return
    let parentId = c.reply_to_id

    // If parent was deleted or doesn't exist, show as top-level
    if (parentId && !commentIds.has(parentId)) {
      parentId = null
    }

    const cText = c.text || c.content || ''
    // Fallback: If no explicit reply_to_id, but text starts with @Name
    if (!parentId && typeof cText === 'string' && cText.startsWith('@')) {
      const match = cText.match(/^@([a-zA-Z\s]+?)\s/)
      if (match) {
        const mentionedName = match[1].trim().toLowerCase()
        const parent = comments.find((p) => {
          if (!p || p.id === c.id) return false
          const pName = (p.author_name || p.author || '').toLowerCase()
          return pName && pName.includes(mentionedName)
        })
        if (parent) {
          parentId = parent.id
        }
      }
    }

    if (parentId) {
      if (!repliesByParent[parentId]) repliesByParent[parentId] = []
      repliesByParent[parentId].push(c)
    } else {
      topLevel.push(c)
    }
  })

  return { topLevel, repliesByParent }
}

const formatBookMetaLine = (book) => {
  const parts = []
  if (book?.pages && Number(book.pages) > 0) {
    parts.push(`${Number(book.pages)} pages`)
  }
  if (book?.published_year) {
    parts.push(`Published in ${book.published_year}`)
  }
  return parts.join(' • ')
}

const getBookExternalLinks = (title, authors) => {
  const cleanTitle = String(title || '')
    .replace(/\s*\([^)]*#\d+[^)]*\)\s*$/g, '')
    .trim()
  const cleanAuthor = String(authors || '')
    .split(',')[0]
    .trim()
  const exactQuery = encodeURIComponent(
    cleanAuthor ? `"${cleanTitle}" ${cleanAuthor}` : `"${cleanTitle}"`
  )
  return {
    amazon: `https://www.amazon.in/s?k=${exactQuery}&i=stripbooks`
  }
}

const formatRatingsCount = (count) => {
  const num = Number(count)
  if (!num || Number.isNaN(num) || num <= 0) return null
  if (num >= 1000000) return `${(num / 1000000).toFixed(1)}M`
  if (num >= 1000) return `${(num / 1000).toFixed(1)}k`
  return String(Math.round(num))
}

const BookRatingBadge = ({ rating, count }) => {
  const numericRating = rating ? Number(rating) : 4.0
  const formattedCount = formatRatingsCount(count)
  return (
    <div className="card-rating-strip">
      <span className="rating-stars-row" aria-label={`${numericRating.toFixed(2)} out of 5 stars`}>
        {[1, 2, 3, 4, 5].map((star) => {
          const fillPct = Math.max(0, Math.min(1, numericRating - (star - 1))) * 100
          const gradId = `star-grad-${star}-${Math.round(numericRating * 100)}`
          return (
            <svg key={star} width="14" height="14" viewBox="0 0 24 24" aria-hidden="true">
              <defs>
                <linearGradient id={gradId}>
                  <stop offset={`${fillPct}%`} stopColor="#F59E0B" />
                  <stop offset={`${fillPct}%`} stopColor="rgba(255, 255, 255, 0.28)" />
                </linearGradient>
              </defs>
              <path
                fill={`url(#${gradId})`}
                d="M12 2.2l2.92 6.06 6.68.93-4.86 4.68 1.18 6.63L12 17.32 6.08 20.5l1.18-6.63L2.4 9.19l6.68-.93L12 2.2z"
              />
            </svg>
          )
        })}
      </span>
      <span>{numericRating.toFixed(2)}</span>
      {formattedCount && <span className="rating-count-subtle">({formattedCount} ratings)</span>}
    </div>
  )
}

const READING_STATUS_OPTIONS = ['Want to Read', 'Currently Reading', 'Already Read']

const ShelfSaveButton = ({ book, saved, onToggle }) => {
  return (
    <button
      type="button"
      className={`btn-card-action btn-save-shelf ${saved ? 'saved' : ''}`}
      onClick={(e) => {
        e.stopPropagation()
        onToggle(book, e)
      }}
    >
      {saved ? '★ Saved to Your Shelf' : '☆ Save to My Shelf'}
    </button>
  )
}

const BookCardFooter = ({ book, userRating, onRate }) => {
  if (!book?.title) return null
  const links = getBookExternalLinks(book.title, book.authors)
  return (
    <div className="book-card-footer-meta" onClick={(e) => e.stopPropagation()}>
      <div className="book-rate-row">
        <span className="book-external-label">Rate this book:</span>
        <div className="book-rate-stars">
          {[1, 2, 3, 4, 5].map((star) => (
            <button
              key={star}
              type="button"
              className={`book-rate-star-btn ${star <= (userRating || 0) ? 'filled' : ''}`}
              onClick={(e) => {
                e.stopPropagation()
                onRate(book, star)
              }}
              title={`Rate ${star} star${star > 1 ? 's' : ''}`}
              aria-label={`Rate ${star} out of 5 stars`}
            >
              {star <= (userRating || 0) ? '★' : '☆'}
            </button>
          ))}
        </div>
        {userRating > 0 && <span className="book-user-rating-pill">{userRating}/5</span>}
      </div>

      <div className="book-external-inline">
        <span className="book-external-label">Get this book:</span>
        <a href={links.amazon} target="_blank" rel="noopener noreferrer" className="book-ext-link">
          Amazon ↗
        </a>
      </div>
    </div>
  )
}

const BookExternalLinksRow = ({ book, centered = false }) => {
  if (!book?.title) return null
  const links = getBookExternalLinks(book.title, book.authors)
  return (
    <div
      className="book-external-links-row"
      style={centered ? { justifyContent: 'center' } : undefined}
      onClick={(e) => e.stopPropagation()}
    >
      <span className="book-external-label">Get this book:</span>
      <a href={links.amazon} target="_blank" rel="noopener noreferrer" className="book-ext-link">
        Amazon ↗
      </a>
    </div>
  )
}

const CommunityBookCover = ({ cover, title, author, genre }) => {
  const [resolvedCover, setResolvedCover] = useState(cover)
  const [imgError, setImgError] = useState(false)

  useEffect(() => {
    // If the cover was erroneously mapped to Mel Robbins' "The Let Them Theory" cover (id 15152033) for a different book
    const isCorruptedCover = cover === 'https://covers.openlibrary.org/b/id/15152033-M.jpg' && !title?.toLowerCase().includes('let them')

    if (cover && !isCorruptedCover) {
      setResolvedCover(cover)
      setImgError(false)
      return
    }

    // Auto-fetch real cover if missing or corrupted
    let active = true
    const fetchRealCover = async () => {
      const cleanTitle = (title || '').trim()
      const cleanAuthor = author && author !== 'Unknown Author' ? author.trim() : ''
      const q = encodeURIComponent(`${cleanTitle} ${cleanAuthor}`.trim())

      try {
        const olRes = await fetch(`https://openlibrary.org/search.json?q=${q}&limit=1`)
        if (olRes.ok) {
          const olData = await olRes.json()
          const coverId = olData?.docs?.[0]?.cover_i
          if (coverId && active) {
            setResolvedCover(`https://covers.openlibrary.org/b/id/${coverId}-M.jpg`)
            setImgError(false)
            return
          }
        }
      } catch { }

      try {
        const gbRes = await fetch(`https://www.googleapis.com/books/v1/volumes?q=${q}&maxResults=1`)
        if (gbRes.ok) {
          const gbData = await gbRes.json()
          const thumb = gbData?.items?.[0]?.volumeInfo?.imageLinks?.thumbnail ||
            gbData?.items?.[0]?.volumeInfo?.imageLinks?.smallThumbnail || null
          if (thumb && active) {
            setResolvedCover(thumb.replace(/^http:\/\//i, 'https://'))
            setImgError(false)
            return
          }
        }
      } catch { }

      if (active) {
        setResolvedCover(null)
      }
    }

    fetchRealCover()
    return () => { active = false }
  }, [cover, title, author])

  const getCoverBg = (g) => {
    if (!g) return 'linear-gradient(135deg, #1b3226 0%, #0d1e16 100%)'
    const lower = g.toLowerCase()
    if (lower.includes('drama') || lower.includes('fiction')) return 'linear-gradient(135deg, #2d3e50 0%, #1a2634 100%)'
    if (lower.includes('self-help') || lower.includes('growth')) return 'linear-gradient(135deg, #8c532b 0%, #542e12 100%)'
    if (lower.includes('philosophy') || lower.includes('spirituality')) return 'linear-gradient(135deg, #233d34 0%, #12211b 100%)'
    if (lower.includes('sci-fi') || lower.includes('fantasy')) return 'linear-gradient(135deg, #37284f 0%, #1f1530 100%)'
    if (lower.includes('romance')) return 'linear-gradient(135deg, #6b283d 0%, #3e1220 100%)'
    if (lower.includes('thriller') || lower.includes('mystery')) return 'linear-gradient(135deg, #2a2a2a 0%, #111111 100%)'
    return 'linear-gradient(135deg, #1b3226 0%, #0d1e16 100%)'
  }

  const showFallback = !resolvedCover || imgError

  return (
    <div className="community-cover-spine-wrap">
      <div className="community-cover-3d">
        {!showFallback ? (
          <img
            src={resolvedCover}
            alt={title}
            onError={() => setImgError(true)}
            className="community-cover-img"
          />
        ) : (
          <div
            className="community-cover-hardcover-fallback"
            style={{ background: getCoverBg(genre) }}
          >
            <div className="community-cover-emboss-border">
              <span className="community-cover-emblem">✦</span>
              <div className="community-cover-fallback-title">
                {title}
              </div>
              <div className="community-cover-fallback-author">
                {author}
              </div>
            </div>
          </div>
        )}
        <div className="community-cover-spine-crease" />
      </div>
    </div>
  )
}

// Crop and compress uploaded avatar image to a square JPEG data URL
function compressImageFile(file, maxDim = 256, quality = 0.82) {
  return new Promise((resolve, reject) => {
    if (!file || !file.type.startsWith('image/')) {
      return reject(new Error('Please select a valid image file.'))
    }
    const reader = new FileReader()
    reader.onerror = () => reject(new Error('Failed to read image file.'))
    reader.onload = (e) => {
      const img = new Image()
      img.onerror = () => reject(new Error('Failed to load image.'))
      img.onload = () => {
        try {
          const canvas = document.createElement('canvas')
          const width = img.naturalWidth || img.width
          const height = img.naturalHeight || img.height

          // Square center crop
          const minSide = Math.min(width, height)
          const sx = (width - minSide) / 2
          const sy = (height - minSide) / 2

          const targetSize = Math.min(maxDim, minSide)
          canvas.width = targetSize
          canvas.height = targetSize

          const ctx = canvas.getContext('2d')
          ctx.imageSmoothingEnabled = true
          ctx.imageSmoothingQuality = 'high'
          ctx.drawImage(img, sx, sy, minSide, minSide, 0, 0, targetSize, targetSize)

          const dataUrl = canvas.toDataURL('image/jpeg', quality)
          resolve(dataUrl)
        } catch (err) {
          reject(err)
        }
      }
      img.src = e.target.result
    }
    reader.readAsDataURL(file)
  })
}

// Color palette for initial-letter avatar fallback
const AVATAR_PALETTE = [
  'linear-gradient(135deg, #1E2E24 0%, #2D4A3A 100%)', // Signature Deep Forest
  'linear-gradient(135deg, #2A3B4C 0%, #3C526A 100%)', // Deep Literary Navy
  'linear-gradient(135deg, #4A2E2B 0%, #6E443F 100%)', // Terracotta Roast
  'linear-gradient(135deg, #2E3E34 0%, #465D4F 100%)', // Pine & Moss
  'linear-gradient(135deg, #3D2B3D 0%, #5E425E 100%)', // Muted Plum
  'linear-gradient(135deg, #3B382A 0%, #5C5741 100%)'  // Warm Vintage Olive
]

function getAvatarBackground(name) {
  if (!name) return AVATAR_PALETTE[0]
  let hash = 0
  for (let i = 0; i < name.length; i++) {
    hash = name.charCodeAt(i) + ((hash << 5) - hash)
  }
  const index = Math.abs(hash) % AVATAR_PALETTE.length
  return AVATAR_PALETTE[index]
}

// Reusable user avatar: displays uploaded image or an elegant Initial Letter circle fallback
function UserAvatar({ src, name = 'Reader', size = 40, className = '', style = {}, onClick, title }) {
  const [imgError, setImgError] = useState(false)
  const initial = (name || 'Reader').trim().charAt(0).toUpperCase() || 'R'

  useEffect(() => {
    setImgError(false)
  }, [src])

  const isOldCartoon = typeof src === 'string' && src.includes('/Avatar/')

  if (src && !imgError && !isOldCartoon) {
    return (
      <img
        src={src}
        alt={name || 'Avatar'}
        className={className}
        onError={() => setImgError(true)}
        onClick={onClick}
        title={title || name}
        style={{
          width: size,
          height: size,
          minWidth: size,
          minHeight: size,
          borderRadius: '50%',
          objectFit: 'cover',
          display: 'block',
          flexShrink: 0,
          ...style
        }}
      />
    )
  }

  const fontSize = Math.max(12, Math.round(size * 0.42))

  return (
    <div
      className={className}
      onClick={onClick}
      title={title || name}
      style={{
        width: size,
        height: size,
        minWidth: size,
        minHeight: size,
        borderRadius: '50%',
        background: getAvatarBackground(name),
        color: '#FFFFFF',
        fontFamily: 'var(--font-heading)',
        fontWeight: 700,
        fontSize: `${fontSize}px`,
        display: 'inline-flex',
        alignItems: 'center',
        justifyContent: 'center',
        textTransform: 'uppercase',
        userSelect: 'none',
        flexShrink: 0,
        boxShadow: 'var(--shadow-sm)',
        lineHeight: 1,
        ...style
      }}
    >
      {initial}
    </div>
  )
}

const FEMALE_AVATAR_SRC = '/Avatar/female_profile.png?v=3'
const MALE_AVATAR_SRC = '/Avatar/male_profile.png?v=3'

const INITIAL_COMMUNITY_POSTS = [
  {
    id: 'post-1',
    book_title: "The Let Them Theory",
    book_author: 'Mel Robbins',
    book_cover: 'https://covers.openlibrary.org/b/id/15152033-M.jpg',
    genre: 'Self-Help & Personal Growth',
    why_loved: "A deeply liberating reminder that so much of our daily anxiety comes from trying to manage how other people perceive, react, or behave towards us. Two simple words — 'Let Them' — give you permission to stop over-explaining yourself, release the need for control you never had, and reclaim all your energy back for your own peace and growth.",
    favorite_quote: 'Let them judge. Let them react. Let them doubt you. Let them be wrong about you. Your peace does not depend on their decision.',
    author_name: 'Simran Chaudhary',
    author_role: 'Your Fellow Reader',
    avatar: null,
    date: '',
    likes: 0,
    user_liked: false,
    liked_by: [],
    comments: []
  }
]

function App() {
  const [query, setQuery] = useState('')
  const [topK, setTopK] = useState(5)
  const [rerank, setRerank] = useState(true)
  const [books, setBooks] = useState([])
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState(null)
  const [latency, setLatency] = useState(null)
  const [lastSearchedQuery, setLastSearchedQuery] = useState('')
  const [lastSearchedTopK, setLastSearchedTopK] = useState(5)
  const [shelfTailoredBooks, setShelfTailoredBooks] = useState([])
  const [shelfTailoredLoading, setShelfTailoredLoading] = useState(false)
  const hasFetchedShelfPicksRef = useRef(false)
  const [askAiResults, setAskAiResults] = useState({})
  const [askAiLoadingKey, setAskAiLoadingKey] = useState(null)
  const [askAiOpenKeys, setAskAiOpenKeys] = useState({})
  const [backendOnline, setBackendOnline] = useState(false)

  // 1. My Reading Shelf (LocalStorage Persistence)
  const [savedBooks, setSavedBooks] = useState(() => {
    try {
      const local = localStorage.getItem('shelfknows_saved_books')
      return local ? JSON.parse(local) : []
    } catch {
      return []
    }
  })
  const [readingStatusMap, setReadingStatusMap] = useState(() => {
    try {
      const local = localStorage.getItem('shelfknows_reading_status_v1')
      return local ? JSON.parse(local) : {}
    } catch {
      return {}
    }
  })
  const [userBookRatings, setUserBookRatings] = useState(() => {
    try {
      const local = localStorage.getItem('shelfknows_user_book_ratings_v1')
      return local ? JSON.parse(local) : {}
    } catch {
      return {}
    }
  })
  const [showShelfModal, setShowShelfModal] = useState(false)
  // Auth & Profile State (Supabase)
  const DEFAULT_USER_QUOTE = {
    id: 'quote-let-them-theory',
    quote: "Let them judge. Let them react. Let them doubt you. Let them be wrong about you. Your peace does not depend on their decision.",
    author: "Mel Robbins",
    book: "The Let Them Theory",
    date: "Nov 2026"
  }
  const cloudSyncedUserIdRef = useRef(null)
  const [user, setUser] = useState(null)

  const requireAuthPrompt = (message) => {
    if (user) return true
    setAuthMode('signin')
    setAuthError(message)
    setShowAuthModal(true)
    return false
  }
  const [profile, setProfile] = useState(null)

  // ShelfKnows Creator / Admin privileges (Simran Chaudhary / Admin role)
  const isCreatorOrAdmin = Boolean(
    profile?.role === 'admin' ||
    profile?.role === 'creator' ||
    user?.email?.toLowerCase().includes('simran') ||
    profile?.full_name?.toLowerCase().includes('simran') ||
    user?.user_metadata?.full_name?.toLowerCase().includes('simran')
  )
  const [showAuthModal, setShowAuthModal] = useState(false)
  const [authMode, setAuthMode] = useState('signin') // 'signin' or 'signup'
  const [authEmail, setAuthEmail] = useState('')
  const [authPassword, setAuthPassword] = useState('')
  const [authFullName, setAuthFullName] = useState('')
  const [authHeadline, setAuthHeadline] = useState('')
  const [authLoading, setAuthLoading] = useState(false)
  const [authError, setAuthError] = useState(null)
  const [authSuccessMsg, setAuthSuccessMsg] = useState(null)
  const [showResetPasswordModal, setShowResetPasswordModal] = useState(false)
  const [isRecoveryFlow, setIsRecoveryFlow] = useState(false)
  const [changePasswordView, setChangePasswordView] = useState('change') // 'change' or 'forgot'
  const [resetEmailInput, setResetEmailInput] = useState('')
  const [currentPassword, setCurrentPassword] = useState('')
  const [newPassword, setNewPassword] = useState('')
  const [confirmPassword, setConfirmPassword] = useState('')
  const [resetPasswordLoading, setResetPasswordLoading] = useState(false)
  const [resetPasswordError, setResetPasswordError] = useState(null)
  const [resetPasswordSuccess, setResetPasswordSuccess] = useState(false)
  const [resetLinkSentMsg, setResetLinkSentMsg] = useState(null)
  const [knownEmails, setKnownEmails] = useState(() => {
    try {
      const stored = JSON.parse(localStorage.getItem('shelfknows_known_emails') || '[]')
      return Array.isArray(stored) ? stored : []
    } catch {
      return []
    }
  })

  const addKnownEmail = (email) => {
    if (!email) return
    const emailLower = email.trim().toLowerCase()
    setKnownEmails((prev) => {
      if (prev.includes(emailLower)) return prev
      const updated = [...prev, emailLower]
      try { localStorage.setItem('shelfknows_known_emails', JSON.stringify(updated)) } catch { }
      return updated
    })
  }
  const [showProfileModal, setShowProfileModal] = useState(false)
  const [showEditProfileModal, setShowEditProfileModal] = useState(false)
  const [showEditPicMenu, setShowEditPicMenu] = useState(false)
  const [cropRawSrc, setCropRawSrc] = useState(null)
  const [cropImgSize, setCropImgSize] = useState({ w: 1, h: 1 })
  const [cropZoom, setCropZoom] = useState(1)
  const [cropOffset, setCropOffset] = useState({ x: 0, y: 0 })
  const cropDragRef = useRef({ active: false, startX: 0, startY: 0, origX: 0, origY: 0 })

  const CROP_VIEW_SIZE = 210

  const getCropMetrics = (imgSize, zoom) => {
    const w = imgSize?.w || 1
    const h = imgSize?.h || 1
    const baseScale = Math.max(CROP_VIEW_SIZE / w, CROP_VIEW_SIZE / h)
    const scale = baseScale * zoom
    const dispW = w * scale
    const dispH = h * scale
    const maxX = Math.max(0, (dispW - CROP_VIEW_SIZE) / 2)
    const maxY = Math.max(0, (dispH - CROP_VIEW_SIZE) / 2)
    return { dispW, dispH, maxX, maxY }
  }

  const clampCropOffset = (x, y, imgSize, zoom) => {
    const { maxX, maxY } = getCropMetrics(imgSize, zoom)
    return {
      x: Math.max(-maxX, Math.min(maxX, x)),
      y: Math.max(-maxY, Math.min(maxY, y))
    }
  }

  const handleApplyCroppedPhoto = () => {
    if (!cropRawSrc) return
    const img = new Image()
    img.onload = () => {
      const outSize = 256
      const canvas = document.createElement('canvas')
      canvas.width = outSize
      canvas.height = outSize
      const ctx = canvas.getContext('2d')
      const { dispW, dispH } = getCropMetrics(cropImgSize, cropZoom)
      const ratio = outSize / CROP_VIEW_SIZE
      const drawW = dispW * ratio
      const drawH = dispH * ratio
      const drawX = (outSize - drawW) / 2 + cropOffset.x * ratio
      const drawY = (outSize - drawH) / 2 + cropOffset.y * ratio
      ctx.drawImage(img, drawX, drawY, drawW, drawH)
      setEditPhoto(canvas.toDataURL('image/jpeg', 0.85))
      setCropRawSrc(null)
      setCropZoom(1)
      setCropOffset({ x: 0, y: 0 })
    }
    img.src = cropRawSrc
  }
  const [editName, setEditName] = useState('')
  const [editEmail, setEditEmail] = useState('')
  const [editPhoto, setEditPhoto] = useState(null)
  const [editHeadline, setEditHeadline] = useState('')
  const [editLoading, setEditLoading] = useState(false)
  const [profileDropdownOpen, setProfileDropdownOpen] = useState(false)
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false)
  const profileDropdownRef = useRef(null)
  const [userPhoto, setUserPhoto] = useState(() => {
    try {
      return localStorage.getItem('shelfknows_user_photo') || null
    } catch {
      return null
    }
  })
  const currentAvatarSrc = userPhoto || null

  // 1b. Reader Profile & Sanctum State
  const [profileActiveTab, setProfileActiveTab] = useState('shelf') // 'shelf' | 'writing' | 'quotes'
  const [shelfFilter, setShelfFilter] = useState('all') // 'all' | 'saved' | 'reading' | 'finished'

  const [shelfBooksStatus, setShelfBooksStatus] = useState(() => {
    try {
      const local = localStorage.getItem('shelfknows_shelf_books_status')
      return local ? JSON.parse(local) : {}
    } catch {
      return {}
    }
  })
  const [openStatusMenuBook, setOpenStatusMenuBook] = useState(null)

  useEffect(() => {
    try {
      localStorage.setItem('shelfknows_shelf_books_status', JSON.stringify(shelfBooksStatus))
    } catch (e) {
      console.error(e)
    }
  }, [shelfBooksStatus])

  const setBookShelfStatus = (bookTitle, status) => {
    setShelfBooksStatus((prev) => ({
      ...prev,
      [bookTitle]: status
    }))
  }

  // User Articles / Essays
  const [userArticles, setUserArticles] = useState(() => {
    try {
      const local = localStorage.getItem('shelfknows_user_articles_v2')
      if (local) {
        return JSON.parse(local)
      }
      return []
    } catch {
      return []
    }
  })

  useEffect(() => {
    try {
      localStorage.setItem('shelfknows_user_articles_v2', JSON.stringify(userArticles))
    } catch (e) {
      console.error(e)
    }
  }, [userArticles])

  // Reading Room Articles (persisted in localStorage v4 + synced with Supabase reading_room_articles)
  const [readingRoomArticles, setReadingRoomArticles] = useState(() => {
    try {
      const local = localStorage.getItem('shelfknows_reading_room_articles_v4')
      if (local) {
        const parsed = JSON.parse(local)
        if (Array.isArray(parsed) && parsed.length > 0) {
          return parsed
        }
      }
      return articlesData
    } catch {
      return articlesData
    }
  })

  useEffect(() => {
    try {
      localStorage.setItem('shelfknows_reading_room_articles_v4', JSON.stringify(readingRoomArticles))
    } catch (e) {
      console.error(e)
    }
  }, [readingRoomArticles])

  const [publicAvatarsByName, setPublicAvatarsByName] = useState({})

  // Load shared Reading Room articles from Supabase when available
  useEffect(() => {
    if (!supabase) return
    let cancelled = false
    const loadRemoteArticles = async () => {
      const avatarMap = {}
      const addAvatar = (rawName, rawAv) => {
        const key = String(rawName || '').trim().toLowerCase()
        if (!key || !rawAv || typeof rawAv !== 'string') return
        if (rawAv.includes('/Avatar/')) return
        if (rawAv.startsWith('data:image') || rawAv.startsWith('http') || rawAv.startsWith('/')) {
          if (!avatarMap[key]) avatarMap[key] = rawAv
        }
      }

      try {
        const { data: profData, error: profErr } = await supabase
          .from('profiles')
          .select('full_name, avatar_url')
          .not('avatar_url', 'is', null)
        if (!profErr && Array.isArray(profData)) {
          profData.forEach((p) => addAvatar(p.full_name, p.avatar_url))
        }
      } catch { }

      try {
        const { data, error } = await supabase
          .from('reading_room_articles')
          .select('*')
          .order('created_at', { ascending: false })
        if (!error && Array.isArray(data) && !cancelled) {
          data.forEach((row) => addAvatar(row.author, row.avatar))
          const mapped = data.map((row) => ({
            id: row.id,
            title: row.title,
            url: row.url,
            platform: row.platform || 'Substack',
            category: row.category,
            coverImage: row.cover_image || '/articles/article1.jpeg',
            teaser: row.teaser || '',
            author: row.author,
            avatar: row.avatar || null,
            date: row.date || '',
            author_id: row.author_id || null
          }))
          const seen = new Set(mapped.map((a) => a.url || a.id))
          const merged = [
            ...mapped,
            ...articlesData.filter((a) => !seen.has(a.url || a.id))
          ]
          setReadingRoomArticles(merged)
        }
      } catch {
        // Table may not exist yet; keep localStorage + articlesData fallback
      }

      if (!cancelled && Object.keys(avatarMap).length > 0) {
        setPublicAvatarsByName((prev) => ({ ...avatarMap, ...prev }))
      }
    }
    loadRemoteArticles()
    return () => { cancelled = true }
  }, [])

  // Reading Room Essay Share State & Handlers
  const [showShareEssayForm, setShowShareEssayForm] = useState(false)
  const [essayUrl, setEssayUrl] = useState('')
  const [essayPlatform, setEssayPlatform] = useState('Substack')
  const [essayCategory, setEssayCategory] = useState('')
  const [essayTitle, setEssayTitle] = useState('')
  const [essayTeaser, setEssayTeaser] = useState('')
  const [essayCoverImage, setEssayCoverImage] = useState('')
  const [essayAuthor, setEssayAuthor] = useState('')
  const [isFetchingPreview, setIsFetchingPreview] = useState(false)
  const [previewFetchStatus, setPreviewFetchStatus] = useState(null)
  const [previewErrorMsg, setPreviewErrorMsg] = useState('')
  const [relevanceWarning, setRelevanceWarning] = useState('')

  const fetchArticleMetadata = async (targetUrl) => {
    if (!targetUrl || !targetUrl.trim()) return
    let cleanUrl = targetUrl.trim()
    if (!cleanUrl.startsWith('http://') && !cleanUrl.startsWith('https://')) {
      cleanUrl = 'https://' + cleanUrl
    }

    const lower = cleanUrl.toLowerCase()
    let detectedPlatform = 'Substack'
    if (lower.includes('medium.com')) {
      detectedPlatform = 'Medium'
    } else if (lower.includes('linkedin.com')) {
      detectedPlatform = 'LinkedIn'
    } else if (lower.includes('substack.com')) {
      detectedPlatform = 'Substack'
    }
    setEssayPlatform(detectedPlatform)

    setIsFetchingPreview(true)
    setPreviewFetchStatus(null)
    setPreviewErrorMsg('')
    setRelevanceWarning('')

    try {
      const apiEndpoint = API_BASE_URL
        ? `${API_BASE_URL}/api/articles/preview?url=${encodeURIComponent(cleanUrl)}`
        : `/api/articles/preview?url=${encodeURIComponent(cleanUrl)}`

      let fetchedData = null
      try {
        const res = await fetch(apiEndpoint)
        if (res.ok) {
          const data = await res.json()
          if (data && data.success && (data.title || data.image || data.description)) {
            fetchedData = data
          }
        }
      } catch (err) {
        console.warn('Backend preview API unreachable, trying client fallback...', err)
      }

      if (!fetchedData) {
        try {
          const microRes = await fetch(`https://api.microlink.io?url=${encodeURIComponent(cleanUrl)}`)
          if (microRes.ok) {
            const microJson = await microRes.json()
            if (microJson && microJson.status === 'success' && microJson.data) {
              const d = microJson.data
              fetchedData = {
                title: d.title || '',
                description: d.description || '',
                image: d.image?.url || d.logo?.url || '',
                author: d.author || '',
                platform: detectedPlatform
              }
            }
          }
        } catch (microErr) {
          console.warn('Microlink fallback error:', microErr)
        }
      }

      if (fetchedData) {
        if (fetchedData.title) setEssayTitle(fetchedData.title)
        if (fetchedData.description) setEssayTeaser(fetchedData.description)
        if (fetchedData.image) setEssayCoverImage(fetchedData.image)
        if (fetchedData.platform) setEssayPlatform(fetchedData.platform)
        if (fetchedData.author && !essayAuthor) {
          setEssayAuthor(fetchedData.author)
        }
        setPreviewFetchStatus('success')

        // Smart Literary Relevance Check
        const textToCheck = `${fetchedData.title || ''} ${fetchedData.description || ''} ${cleanUrl}`.toLowerCase()
        const spamKeywords = [
          'crypto', 'bitcoin', 'blockchain', 'solana', 'ethereum', 'forex', 'web3', 'nft',
          'reactjs', 'kubernetes', 'docker container', 'python tutorial', 'machine learning model',
          'affiliate marketing', 'dropshipping', 'day trading', 'b2b sales', 'seo ranking'
        ]
        const foundSpam = spamKeywords.find((kw) => textToCheck.includes(kw))
        if (foundSpam) {
          setRelevanceWarning(`This essay appears to mention "${foundSpam}". A gentle reminder: The Reading Room is a quiet sanctuary exclusively for books, literature, reading habits, and personal reflections.`)
        } else {
          setRelevanceWarning('')
        }
      } else {
        setPreviewFetchStatus('fallback')
      }
    } catch (e) {
      console.error('Error fetching preview:', e)
      setPreviewFetchStatus('error')
      setPreviewErrorMsg('Could not auto-fetch metadata. Please fill in the details below.')
    } finally {
      setIsFetchingPreview(false)
    }
  }

  const handlePublishReadingRoomEssay = (e) => {
    e.preventDefault()
    if (!requireAuthPrompt('Please sign in or create an account to share an article.')) return
    if (!essayUrl.trim()) return
    if (!essayCategory) {
      alert('Please select a literary category / shelf for your essay.')
      return
    }

    let finalUrl = essayUrl.trim()
    if (!finalUrl.startsWith('http://') && !finalUrl.startsWith('https://')) {
      finalUrl = 'https://' + finalUrl
    }

    let finalTitle = essayTitle.trim()
    if (!finalTitle) {
      if (finalUrl.includes('/p/')) {
        const slug = finalUrl.split('/p/')[1].split('?')[0].replace(/[-_]/g, ' ')
        finalTitle = slug.charAt(0).toUpperCase() + slug.slice(1)
      } else {
        finalTitle = 'Book Essay & Reflections'
      }
    }

    const authorDisplayName = essayAuthor.trim() || profile?.full_name || user?.user_metadata?.full_name || 'Simran Chaudhary'
    const newId = `essay-${Date.now()}`

    const newArticle = {
      id: newId,
      title: finalTitle,
      url: finalUrl,
      platform: essayPlatform || 'Substack',
      category: essayCategory || 'Book Reflections & Reviews',
      coverImage: essayCoverImage.trim() || '/articles/article1.jpeg',
      teaser: essayTeaser.trim() || `A thoughtful essay shared by ${authorDisplayName} on ${essayPlatform || 'Substack'}.`,
      author: authorDisplayName,
      avatar: userPhoto || null,
      date: new Date().toLocaleDateString('en-US', { month: 'short', year: 'numeric' }),
      author_id: user?.id || null
    }

    setReadingRoomArticles((prev) => [newArticle, ...prev])

    // Sync to Supabase reading_room_articles (non-blocking)
    if (supabase) {
      supabase
        .from('reading_room_articles')
        .insert([{
          id: newArticle.id,
          title: newArticle.title,
          url: newArticle.url,
          platform: newArticle.platform,
          category: newArticle.category,
          cover_image: newArticle.coverImage,
          teaser: newArticle.teaser,
          author: newArticle.author,
          avatar: newArticle.avatar,
          date: newArticle.date,
          author_id: newArticle.author_id
        }])
        .then(() => { })
        .catch(() => { })
    }

    // Sync to user profile articles
    const userArt = {
      id: newId,
      title: newArticle.title,
      url: newArticle.url,
      platform: newArticle.platform,
      category: newArticle.category,
      coverImage: newArticle.coverImage,
      date: newArticle.date
    }
    setUserArticles((prev) => [userArt, ...prev.filter((a) => a.id !== newId)])

    // Reset form
    setEssayUrl('')
    setEssayTitle('')
    setEssayTeaser('')
    setEssayCoverImage('')
    setEssayAuthor('')
    setEssayPlatform('Substack')
    setEssayCategory('')
    setPreviewFetchStatus(null)
    setRelevanceWarning('')
    setShowShareEssayForm(false)
  }

  const handleDeleteReadingRoomArticle = (id) => {
    setReadingRoomArticles((prev) => prev.filter((a) => a.id !== id))
    setUserArticles((prev) => prev.filter((a) => a.id !== id))
    if (supabase) {
      supabase
        .from('reading_room_articles')
        .delete()
        .eq('id', id)
        .then(() => { })
        .catch(() => { })
    }
  }

  const [showAddArticleForm, setShowAddArticleForm] = useState(false)
  const [newArticleTitle, setNewArticleTitle] = useState('')
  const [newArticleUrl, setNewArticleUrl] = useState('')
  const [newArticlePlatform, setNewArticlePlatform] = useState('Substack')

  const handleAddArticle = (e) => {
    e.preventDefault()
    if (!newArticleTitle.trim() || !newArticleUrl.trim()) return
    let finalUrl = newArticleUrl.trim()
    if (!finalUrl.startsWith('http://') && !finalUrl.startsWith('https://')) {
      finalUrl = 'https://' + finalUrl
    }
    const newId = `art-${Date.now()}`
    const authorDisplayName = profile?.full_name || user?.user_metadata?.full_name || 'Simran Chaudhary'
    const newArt = {
      id: newId,
      title: newArticleTitle.trim(),
      url: finalUrl,
      platform: newArticlePlatform || 'Substack',
      date: new Date().toLocaleDateString('en-US', { month: 'short', year: 'numeric' })
    }
    setUserArticles((prev) => [newArt, ...prev])

    // Also share to Reading Room
    const readingRoomArt = {
      id: newId,
      title: newArt.title,
      url: newArt.url,
      platform: newArt.platform,
      category: 'READER PSYCHOLOGY & HABITS',
      coverImage: '/articles/article1.jpeg',
      teaser: 'An essay shared by ' + authorDisplayName,
      author: authorDisplayName,
      avatar: userPhoto || null,
      date: newArt.date,
      author_id: user?.id || null
    }
    setReadingRoomArticles((prev) => [readingRoomArt, ...prev.filter((a) => a.id !== newId)])

    setNewArticleTitle('')
    setNewArticleUrl('')
    setNewArticlePlatform('Substack')
    setShowAddArticleForm(false)
  }

  const handleDeleteArticle = (id) => {
    setUserArticles((prev) => prev.filter((a) => a.id !== id))
    setReadingRoomArticles((prev) => prev.filter((a) => a.id !== id))
    if (supabase) {
      supabase
        .from('reading_room_articles')
        .delete()
        .eq('id', id)
        .then(() => { })
        .catch(() => { })
    }
  }

  // User Quotes (Community Highlights & Favorite Book Lines)
  const [userQuotes, setUserQuotes] = useState(() => {
    const defaultQuote = {
      id: 'quote-let-them-theory',
      quote: "Let them judge. Let them react. Let them doubt you. Let them be wrong about you. Your peace does not depend on their decision.",
      author: "Mel Robbins",
      book: "The Let Them Theory",
      date: "Nov 2026"
    }

    try {
      // 1. Check updated v2 storage
      const localV2 = localStorage.getItem('shelfknows_user_quotes_v2')
      if (localV2) {
        const parsed = JSON.parse(localV2)
        if (Array.isArray(parsed)) {
          return parsed.filter(q => q.id !== 'quote-sample-1' && !q.quote.includes("A reader lives a thousand lives"))
        }
      }

      // 2. Migrate from v1 storage (cleaning out old dummy sample quote)
      const localV1 = localStorage.getItem('shelfknows_user_quotes')
      if (localV1) {
        const parsed = JSON.parse(localV1)
        if (Array.isArray(parsed)) {
          const cleaned = parsed.filter(q => q.id !== 'quote-sample-1' && !q.quote.includes("A reader lives a thousand lives"))
          if (cleaned.length > 0) {
            const hasDefault = cleaned.some(q => q.quote.toLowerCase() === defaultQuote.quote.toLowerCase())
            return hasDefault ? cleaned : [defaultQuote, ...cleaned]
          }
        }
      }

      return [defaultQuote]
    } catch {
      return [defaultQuote]
    }
  })

  useEffect(() => {
    try {
      localStorage.setItem('shelfknows_user_quotes_v2', JSON.stringify(userQuotes))
      localStorage.removeItem('shelfknows_user_quotes')
    } catch (e) {
      console.error(e)
    }
  }, [userQuotes])

  const handleDeleteQuote = (id) => {
    setUserQuotes((prev) => prev.filter((q) => q.id !== id))
  }

  // 2. The Reader Community State & Discussions
  const [communityPosts, setCommunityPosts] = useState(() => {
    try {
      const local = localStorage.getItem('shelfknows_community_posts_v9')
      if (local) {
        const parsed = JSON.parse(local)
        if (Array.isArray(parsed)) {
          const resolveAvatar = (av) => {
            if (av && typeof av === 'string' && (av.startsWith('data:image') || (av.startsWith('http') && !av.includes('/Avatar/')))) {
              return av
            }
            return null
          }

          return parsed.map((p, idx) => {
            const initialMatch = INITIAL_COMMUNITY_POSTS.find((ip) => ip.id === p.id)
            if (initialMatch) {
              return {
                ...initialMatch,
                ...p,
                book_title: initialMatch.book_title,
                book_author: initialMatch.book_author,
                book_cover: initialMatch.book_cover,
                why_loved: initialMatch.why_loved,
                favorite_quote: initialMatch.favorite_quote,
                genre: initialMatch.genre,
                author_role: 'Your Fellow Reader',
                date: '',
                avatar: resolveAvatar(initialMatch.avatar || p.avatar),
                liked_by: Array.isArray(p.liked_by) ? p.liked_by : (initialMatch.liked_by || []),
                comments: Array.isArray(p.comments) ? p.comments : (initialMatch.comments || [])
              }
            }

            const isCorruptedCover = p.book_cover === 'https://covers.openlibrary.org/b/id/15152033-M.jpg' && !p.book_title?.toLowerCase().includes('let them')

            return {
              ...p,
              book_cover: isCorruptedCover ? null : p.book_cover,
              avatar: resolveAvatar(p.avatar),
              liked_by: Array.isArray(p.liked_by) ? p.liked_by : [],
              comments: Array.isArray(p.comments) ? p.comments : []
            }
          })
        }
      }
      return INITIAL_COMMUNITY_POSTS
    } catch {
      return INITIAL_COMMUNITY_POSTS
    }
  })

  useEffect(() => {
    try {
      localStorage.setItem('shelfknows_community_posts_v9', JSON.stringify(communityPosts))
    } catch (e) {
      console.error(e)
    }
  }, [communityPosts])

  // Load shared Community posts, likes & thoughts from Supabase when available
  useEffect(() => {
    if (!supabase) return
    let cancelled = false
    const loadRemoteCommunityPosts = async () => {
      try {
        const { data, error } = await supabase
          .from('community_posts')
          .select('*')
          .order('created_at', { ascending: false })
        if (error || !Array.isArray(data) || cancelled) return

        const activeNameLower = (profile?.full_name || user?.user_metadata?.full_name || '').trim().toLowerCase()
        const mapped = data.map((row) => {
          const likedList = Array.isArray(row.liked_by) ? row.liked_by : []
          const commentsList = Array.isArray(row.comments) ? row.comments : []
          return {
            id: row.id,
            author_id: row.author_id || null,
            book_title: row.book_title,
            book_author: row.book_author || 'Unknown Author',
            book_cover: row.book_cover || null,
            genre: row.genre || 'Other',
            why_loved: row.why_loved || '',
            favorite_quote: row.favorite_quote || '',
            author_name: row.author_name || 'Fellow Reader',
            author_role: row.author_role || 'Your Fellow Reader',
            avatar: row.avatar || null,
            date: '',
            likes: typeof row.likes === 'number' ? row.likes : likedList.length,
            user_liked: activeNameLower ? likedList.some((u) => u?.name?.toLowerCase() === activeNameLower) : false,
            liked_by: likedList,
            comments: commentsList
          }
        })

        const seenIds = new Set(mapped.map((p) => p.id))
        const merged = [
          ...mapped,
          ...INITIAL_COMMUNITY_POSTS.filter((p) => !seenIds.has(p.id))
        ]
        if (!cancelled) {
          setCommunityPosts(merged)
        }
      } catch {
        // Table may not exist yet; keep localStorage fallback
      }
    }
    loadRemoteCommunityPosts()
    return () => { cancelled = true }
  }, [])

  const syncCommunityPostToCloud = (post) => {
    if (!supabase || !post?.id) return
    supabase
      .from('community_posts')
      .upsert({
        id: post.id,
        book_title: post.book_title,
        book_author: post.book_author || 'Unknown Author',
        book_cover: post.book_cover || null,
        genre: post.genre || 'Other',
        why_loved: post.why_loved || '',
        favorite_quote: post.favorite_quote || '',
        author_name: post.author_name || 'Fellow Reader',
        author_role: post.author_role || 'Your Fellow Reader',
        avatar: post.avatar || null,
        author_id: post.author_id || null,
        likes: post.likes || 0,
        liked_by: Array.isArray(post.liked_by) ? post.liked_by : [],
        comments: Array.isArray(post.comments) ? post.comments : []
      }, { onConflict: 'id' })
      .then(() => { })
      .catch(() => { })
  }

  const [showCommunityForm, setShowCommunityForm] = useState(false)
  const [commBookTitle, setCommBookTitle] = useState('')
  const [commBookAuthor, setCommBookAuthor] = useState('')
  const [commGenre, setCommGenre] = useState('')
  const [commWhyLoved, setCommWhyLoved] = useState('')
  const [commQuote, setCommQuote] = useState('')
  const [commAuthorName, setCommAuthorName] = useState('')
  const [commAuthorRole, setCommAuthorRole] = useState('')
  const [commentInputs, setCommentInputs] = useState({})
  const [commenterNameInputs, setCommenterNameInputs] = useState({})
  const [openComments, setOpenComments] = useState({})
  const [replyingTo, setReplyingTo] = useState({})
  const [showLikesModal, setShowLikesModal] = useState(null)
  const [communityGenreFilter, setCommunityGenreFilter] = useState('all') // 'all' | genre name

  const filteredCommunityPosts = communityGenreFilter === 'all'
    ? communityPosts
    : communityPosts.filter((p) => (p.genre || 'Other') === communityGenreFilter)

  // Track community recommendations authored in this browser session
  const [myCommunityPostIds, setMyCommunityPostIds] = useState(() => {
    try {
      const stored = JSON.parse(localStorage.getItem('shelfknows_my_community_post_ids') || '[]')
      return Array.isArray(stored) ? stored : []
    } catch {
      return []
    }
  })

  const handleCreateCommunityPost = async (e) => {
    e.preventDefault()
    if (!requireAuthPrompt('Please sign in or create an account to recommend a book.')) return
    if (!commBookTitle.trim() || !commWhyLoved.trim()) return

    const authorDisplayName = commAuthorName.trim() || (user ? (profile?.full_name || user?.user_metadata?.full_name || 'Reader') : 'Fellow Reader')
    const activeAvatar = userPhoto || null
    const titleVal = commBookTitle.trim()
    const authorVal = commBookAuthor.trim() || 'Unknown Author'

    let coverUrl = null
    const cleanTitle = titleVal.trim()
    const cleanAuthor = authorVal !== 'Unknown Author' ? authorVal.trim() : ''
    const searchQ = encodeURIComponent(`${cleanTitle} ${cleanAuthor}`.trim())

    // 1. Try Open Library for authentic book cover
    try {
      const olRes = await fetch(`https://openlibrary.org/search.json?q=${searchQ}&limit=1`)
      if (olRes.ok) {
        const olData = await olRes.json()
        const coverId = olData?.docs?.[0]?.cover_i
        if (coverId) {
          coverUrl = `https://covers.openlibrary.org/b/id/${coverId}-M.jpg`
        }
      }
    } catch { }

    // 2. Fallback to Google Books
    if (!coverUrl) {
      try {
        const res = await fetch(`https://www.googleapis.com/books/v1/volumes?q=${searchQ}&maxResults=1`)
        if (res.ok) {
          const data = await res.json()
          const thumb = data?.items?.[0]?.volumeInfo?.imageLinks?.thumbnail ||
            data?.items?.[0]?.volumeInfo?.imageLinks?.smallThumbnail || null
          if (thumb) {
            coverUrl = thumb.replace(/^http:\/\//i, 'https://')
          }
        }
      } catch { }
    }

    const authorHeadline = commAuthorRole.trim() || profile?.headline || user?.user_metadata?.headline || 'Reader'

    const newPost = {
      id: `post-${Date.now()}`,
      author_id: user?.id || null,
      book_title: titleVal,
      book_author: authorVal,
      book_cover: coverUrl,
      genre: commGenre.trim() || 'Other',
      why_loved: commWhyLoved.trim(),
      favorite_quote: commQuote.trim() || '',
      author_name: authorDisplayName,
      author_role: authorHeadline,
      avatar: activeAvatar,
      date: 'Just now',
      likes: 0,
      user_liked: false,
      liked_by: [],
      comments: []
    }

    setCommunityPosts((prev) => [newPost, ...prev])
    syncCommunityPostToCloud(newPost)
    setMyCommunityPostIds((prev) => {
      const updated = [newPost.id, ...prev]
      try {
        localStorage.setItem('shelfknows_my_community_post_ids', JSON.stringify(updated))
      } catch { }
      return updated
    })

    // Auto-sync favorite quote to Profile ("Your Favorite Book Lines & Quotes") if provided
    if (commQuote.trim()) {
      const cleanQuote = commQuote.trim().replace(/^["“'‘]+/, '').replace(/["”'’]+$/, '').trim()
      if (cleanQuote) {
        const newQuoteItem = {
          id: `quote-${Date.now()}`,
          quote: cleanQuote,
          author: authorVal !== 'Unknown Author' ? authorVal : '',
          book: titleVal,
          date: new Date().toLocaleDateString('en-US', { month: 'short', year: 'numeric' })
        }
        setUserQuotes((prev) => [newQuoteItem, ...prev.filter((q) => q.quote.toLowerCase() !== cleanQuote.toLowerCase())])
      }
    }

    setCommBookTitle('')
    setCommBookAuthor('')
    setCommGenre('')
    setCommWhyLoved('')
    setCommQuote('')
    setCommAuthorName('')
    setCommAuthorRole('')
    setShowCommunityForm(false)
  }

  const handleDeleteCommunityPost = (postId) => {
    setCommunityPosts((prev) => prev.filter((p) => p.id !== postId))
    if (supabase) {
      supabase
        .from('community_posts')
        .delete()
        .eq('id', postId)
        .then(() => { })
        .catch(() => { })
    }
    setMyCommunityPostIds((prev) => {
      const updated = prev.filter((id) => id !== postId)
      try {
        localStorage.setItem('shelfknows_my_community_post_ids', JSON.stringify(updated))
      } catch { }
      return updated
    })
  }

  const canManageCommunityPost = (post) => {
    if (!post) return false
    // ShelfKnows Creator / Admin has master permission to delete any recommendation
    if (isCreatorOrAdmin) return true

    const activeName = (profile?.full_name || user?.user_metadata?.full_name || (user ? 'Reader' : 'Simran Chaudhary')).trim().toLowerCase()
    const activeId = user?.id || null
    const postAuthor = (post.author_name || '').trim().toLowerCase()
    const isLocalPost = myCommunityPostIds.includes(post.id)
    const isOwnPost = (activeId && post.author_id && post.author_id === activeId) ||
      (activeName && postAuthor && activeName === postAuthor) ||
      isLocalPost
    return Boolean(isOwnPost)
  }

  const handleToggleLike = (postId) => {
    if (!requireAuthPrompt('Please sign in or create an account to like recommendations.')) return
    const activeName = (profile?.full_name || user?.user_metadata?.full_name || 'Reader').trim()
    const activeAvatar = userPhoto || null

    setCommunityPosts((prev) =>
      prev.map((p) => {
        if (p.id === postId) {
          const isLiked = p.user_liked
          let newLikedBy = Array.isArray(p.liked_by) ? [...p.liked_by] : []

          if (isLiked) {
            newLikedBy = newLikedBy.filter((u) => u.name?.toLowerCase() !== activeName.toLowerCase())
          } else {
            newLikedBy = [{ name: activeName, role: 'Fellow Reader', avatar: activeAvatar }, ...newLikedBy]
          }

          const updatedPost = {
            ...p,
            user_liked: !isLiked,
            likes: newLikedBy.length,
            liked_by: newLikedBy
          }

          setShowLikesModal((curr) => (curr && curr.id === postId ? updatedPost : curr))
          syncCommunityPostToCloud(updatedPost)

          return updatedPost
        }
        return p
      })
    )
  }

  const handleToggleComments = (postId) => {
    setOpenComments((prev) => ({
      ...prev,
      [postId]: !prev[postId]
    }))
  }

  const getAuthorAvatar = (name, explicitAvatar) => {
    const aName = (name || '').trim().toLowerCase()
    const activeName = (profile?.full_name || user?.user_metadata?.full_name || (user ? 'Reader' : '')).trim().toLowerCase()
    if (user && (aName === activeName || aName === 'you' || aName === 'reader' || (aName.includes('simran') && activeName.includes('simran')))) {
      return userPhoto || publicAvatarsByName[aName] || null
    }

    if (explicitAvatar && typeof explicitAvatar === 'string') {
      if (explicitAvatar.startsWith('data:image') || (explicitAvatar.startsWith('http') && !explicitAvatar.includes('/Avatar/'))) {
        return explicitAvatar
      }
    }

    if (aName && publicAvatarsByName[aName]) {
      return publicAvatarsByName[aName]
    }
    return null
  }

  const getCommentAvatar = (comment) => {
    return getAuthorAvatar(comment?.author_name || comment?.author, comment?.avatar)
  }

  const getAuthorHeadline = (authorName, articleRole) => {
    const aName = (authorName || '').trim().toLowerCase()
    const activeName = (profile?.full_name || user?.user_metadata?.full_name || (user ? 'Reader' : 'Simran Chaudhary')).trim().toLowerCase()
    if (aName === activeName || aName === 'you' || aName === 'reader' || (aName.includes('simran') && activeName.includes('simran'))) {
      const userHl = profile?.headline || user?.user_metadata?.headline
      if (userHl && userHl.trim() && userHl.trim() !== 'Reader & Story Explorer') {
        return userHl.trim()
      }
      return articleRole || 'Your Fellow Reader'
    }
    return articleRole || 'Your Fellow Reader'
  }

  const handleAddComment = (postId, e) => {
    e.preventDefault()
    if (!requireAuthPrompt('Please sign in or create an account to share your thoughts.')) return
    const text = (commentInputs[postId] || '').trim()
    if (!text) return

    const commenterName = user
      ? (profile?.full_name || user?.user_metadata?.full_name || 'Reader')
      : 'Fellow Reader'
    const parentReply = replyingTo[postId]
    const activeCommenterAvatar = userPhoto || null

    const newComment = {
      id: `c-${Date.now()}`,
      author_id: user?.id || null,
      author_name: commenterName,
      avatar: activeCommenterAvatar,
      text,
      date: 'Just now',
      reply_to_id: parentReply?.id || null,
      reply_to_name: parentReply?.name || null
    }

    setCommunityPosts((prev) =>
      prev.map((p) => {
        if (p.id === postId) {
          const updated = {
            ...p,
            comments: [...(p.comments || []), newComment]
          }
          syncCommunityPostToCloud(updated)
          return updated
        }
        return p
      })
    )

    setCommentInputs((prev) => ({ ...prev, [postId]: '' }))
    setReplyingTo((prev) => ({ ...prev, [postId]: null }))
  }

  const canDeleteComment = (post, comment) => {
    if (!post || !comment) return false
    // ShelfKnows Creator / Admin can moderate and delete any negative or spam comment
    if (isCreatorOrAdmin) return true

    const activeName = (profile?.full_name || user?.user_metadata?.full_name || (user ? 'Reader' : 'Simran Chaudhary')).trim().toLowerCase()
    const activeId = user?.id || null

    const commentAuthor = (comment.author_name || comment.author || '').trim().toLowerCase()
    const postAuthor = (post.author_name || '').trim().toLowerCase()

    // 1. Is it the user's own comment?
    const isOwnComment = (activeId && comment.author_id && comment.author_id === activeId) ||
      (activeName && commentAuthor && activeName === commentAuthor)

    // 2. Is it a comment on the user's own post?
    const isOwnPost = (activeId && post.author_id && post.author_id === activeId) ||
      (activeName && postAuthor && activeName === postAuthor)

    return Boolean(isOwnComment || isOwnPost)
  }

  const handleDeleteComment = (postId, commentId) => {
    const post = communityPosts.find((p) => p.id === postId)
    if (!post) return

    const targetComment = (post.comments || []).find((c) => c && c.id === commentId)
    if (!targetComment) return

    // Enforce permission: User can only delete their own comment OR any comment on their own post
    if (!canDeleteComment(post, targetComment)) {
      alert("You only have permission to delete your own comments or comments made on your recommendations.")
      return
    }

    setCommunityPosts((prev) =>
      prev.map((p) => {
        if (p.id === postId) {
          const updated = {
            ...p,
            comments: (p.comments || []).filter((c) => c && c.id !== commentId && c.reply_to_id !== commentId)
          }
          syncCommunityPostToCloud(updated)
          return updated
        }
        return p
      })
    )
    setReplyingTo((prev) => (prev[postId]?.id === commentId ? { ...prev, [postId]: null } : prev))
  }

  // 3. Full Page Routing & Modals
  const getPageFromHash = () => {
    const hash = window.location.hash.replace('#/', '').replace('#', '').toLowerCase()
    if (hash === 'architecture') return 'about'
    if (hash.startsWith('articles') || hash.startsWith('reading-room')) return 'articles'
    if (hash === 'community' || hash === 'share-a-book' || hash === 'share-book' || hash === 'recommend') return 'community'
    if (['authors', 'articles', 'reading-room', 'about', 'profile', 'community'].includes(hash)) {
      return hash === 'reading-room' ? 'articles' : hash
    }
    return 'home'
  }

  const getInitialArticleId = () => {
    const rawHash = window.location.hash.replace('#/', '').replace('#', '')
    if (rawHash.toLowerCase().startsWith('articles/') || rawHash.toLowerCase().startsWith('reading-room/')) {
      const parts = rawHash.split('/')
      if (parts[1]) return parts[1]
    }
    try {
      return sessionStorage.getItem('shelfknows_active_article_id') || null
    } catch {
      return null
    }
  }

  const [currentPage, setCurrentPage] = useState(getPageFromHash)
  const [selectedArticleId, setSelectedArticleId] = useState(getInitialArticleId)
  const [detailBook, setDetailBook] = useState(null)
  const [detailReturnPage, setDetailReturnPage] = useState('home')
  const [detailReturnScrollY, setDetailReturnScrollY] = useState(0)
  const [detailAuthorMeta, setDetailAuthorMeta] = useState(null)
  const [selectedAuthorMeta, setSelectedAuthorMeta] = useState(null)

  useEffect(() => {
    const rawAuthors = detailBook?.authors || ''
    const primaryAuthor = String(rawAuthors).split(',')[0].trim()
    if (!detailBook || !primaryAuthor || primaryAuthor.toLowerCase() === 'unknown author') {
      setDetailAuthorMeta(null)
      return
    }
    let cancelled = false
    const loadAuthorMeta = async () => {
      try {
        const res = await fetch(`${API_BASE_URL}/api/authors/popular?q=${encodeURIComponent(primaryAuthor)}&limit=1`)
        if (!res.ok) return
        const data = await res.json()
        const match = (data.authors || [])[0] || null
        if (!cancelled) setDetailAuthorMeta(match)
      } catch {
        if (!cancelled) setDetailAuthorMeta(null)
      }
    }
    loadAuthorMeta()
    return () => { cancelled = true }
  }, [detailBook])

  const openBookDetailPage = (book, returnTo) => {
    if (!book) return
    if (currentPage !== 'book-detail') {
      setDetailReturnScrollY(window.scrollY || 0)
    }
    setDetailBook(book)
    setDetailReturnPage(returnTo || (currentPage === 'book-detail' ? detailReturnPage : currentPage))
    setCurrentPage('book-detail')
    window.scrollTo({ top: 0, behavior: 'smooth' })
  }

  const closeBookDetailPage = () => {
    const target = detailReturnPage && detailReturnPage !== 'book-detail' ? detailReturnPage : 'home'
    const restoreY = detailReturnScrollY || 0
    setCurrentPage(target)
    setDetailBook(null)
    requestAnimationFrame(() => {
      requestAnimationFrame(() => {
        window.scrollTo({ top: restoreY, behavior: 'auto' })
      })
    })
  }

  // Derives from readingRoomArticles and articlesData
  const selectedArticle = selectedArticleId
    ? (readingRoomArticles.find((a) => a.id === selectedArticleId || (selectedArticleId === 'ghost-on-your-bookshelf' && a.id === 'unread-bookshelf'))
      || articlesData.find((a) => a.id === selectedArticleId || (selectedArticleId === 'ghost-on-your-bookshelf' && a.id === 'unread-bookshelf'))
      || null)
    : null

  const handleOpenArticle = (article) => {
    setSelectedArticleId(article.id)
    try {
      sessionStorage.setItem('shelfknows_active_article_id', article.id)
    } catch { }
    window.location.hash = `#/reading-room/${article.id}`
    window.scrollTo({ top: 0, behavior: 'smooth' })
  }

  const handleCloseArticle = () => {
    setSelectedArticleId(null)
    try {
      sessionStorage.removeItem('shelfknows_active_article_id')
    } catch { }
    window.location.hash = '#/reading-room'
    window.scrollTo({ top: 0, behavior: 'smooth' })
  }

  const navigateTo = (page) => {
    setMobileMenuOpen(false)
    setCurrentPage(page)
    setShowCommunityForm(false)
    setShowShareEssayForm(false)
    if (page === 'authors') {
      setSelectedAuthor(null)
    }
    if (page === 'articles') {
      setSelectedArticleId(null)
      try {
        sessionStorage.removeItem('shelfknows_active_article_id')
      } catch { }
    }
    const hashPath = page === 'home'
      ? '#/'
      : (page === 'articles'
        ? '#/reading-room'
        : `#/${page}`)
    window.location.hash = hashPath
    window.scrollTo({ top: 0, behavior: 'smooth' })
  }

  useEffect(() => {
    const handleHashChange = () => {
      const p = getPageFromHash()
      setCurrentPage(p)
      setShowCommunityForm(false)
      setShowShareEssayForm(false)
      const rawHash = window.location.hash.replace('#/', '').replace('#', '')
      if (rawHash.toLowerCase().startsWith('articles/') || rawHash.toLowerCase().startsWith('reading-room/')) {
        const id = rawHash.split('/')[1]
        if (id) {
          setSelectedArticleId(id)
          try {
            sessionStorage.setItem('shelfknows_active_article_id', id)
          } catch { }
        }
      } else if (rawHash.toLowerCase() === 'articles' || rawHash.toLowerCase() === 'reading-room') {
        setSelectedArticleId(null)
        try {
          sessionStorage.removeItem('shelfknows_active_article_id')
        } catch { }
      }
      window.scrollTo({ top: 0, behavior: 'smooth' })
    }
    window.addEventListener('hashchange', handleHashChange)
    return () => window.removeEventListener('hashchange', handleHashChange)
  }, [])

  const [selectedBook, setSelectedBook] = useState(null)

  // About ShelfKnows FAQ accordion state
  const [openArchFaq, setOpenArchFaq] = useState(null)
  const toggleArchFaq = (idx) => {
    setOpenArchFaq((prev) => (prev === idx ? null : idx))
  }

  // 3. Authors Showcase & Catalog State
  const [popularAuthors, setPopularAuthors] = useState([])
  const [loadingAuthors, setLoadingAuthors] = useState(false)
  const [authorSearchQuery, setAuthorSearchQuery] = useState('')
  const [selectedAuthor, setSelectedAuthor] = useState(null)

  useEffect(() => {
    if (!selectedAuthor) {
      setSelectedAuthorMeta(null)
      return
    }
    const localMatch = popularAuthors.find(
      (a) => String(a.name || '').trim().toLowerCase() === String(selectedAuthor).trim().toLowerCase()
    )
    if (localMatch) {
      setSelectedAuthorMeta(localMatch)
      return
    }
    let cancelled = false
    const fetchSelectedMeta = async () => {
      try {
        const res = await fetch(`${API_BASE_URL}/api/authors/popular?q=${encodeURIComponent(selectedAuthor)}&limit=1`)
        if (!res.ok) return
        const data = await res.json()
        const match = (data.authors || [])[0] || null
        if (!cancelled) setSelectedAuthorMeta(match)
      } catch {
        if (!cancelled) setSelectedAuthorMeta(null)
      }
    }
    fetchSelectedMeta()
    return () => { cancelled = true }
  }, [selectedAuthor, popularAuthors])
  const [authorBooks, setAuthorBooks] = useState([])
  const [authorTotalAvailable, setAuthorTotalAvailable] = useState(0)
  const [authorProfileStats, setAuthorProfileStats] = useState(null)
  const [loadingAuthorBooks, setLoadingAuthorBooks] = useState(false)
  const [authorCurrentPage, setAuthorCurrentPage] = useState(1)
  const AUTHOR_BOOKS_PER_PAGE = 5

  const getAuthorPageNumbers = () => {
    const totalPages = Math.ceil(authorBooks.length / AUTHOR_BOOKS_PER_PAGE)
    if (totalPages <= 7) {
      return Array.from({ length: totalPages }, (_, i) => i + 1)
    }
    if (authorCurrentPage <= 4) {
      return [1, 2, 3, 4, 5, '...', totalPages]
    }
    if (authorCurrentPage >= totalPages - 3) {
      return [1, '...', totalPages - 4, totalPages - 3, totalPages - 2, totalPages - 1, totalPages]
    }
    return [1, '...', authorCurrentPage - 1, authorCurrentPage, authorCurrentPage + 1, '...', totalPages]
  }

  const [authorsCatalogCurrentPage, setAuthorsCatalogCurrentPage] = useState(1)
  const AUTHORS_PER_PAGE = 8

  const getAuthorsCatalogPageNumbers = () => {
    const totalPages = Math.ceil(popularAuthors.length / AUTHORS_PER_PAGE)
    if (totalPages <= 7) {
      return Array.from({ length: totalPages }, (_, i) => i + 1)
    }
    if (authorsCatalogCurrentPage <= 4) {
      return [1, 2, 3, 4, 5, '...', totalPages]
    }
    if (authorsCatalogCurrentPage >= totalPages - 3) {
      return [1, '...', totalPages - 4, totalPages - 3, totalPages - 2, totalPages - 1, totalPages]
    }
    return [1, '...', authorsCatalogCurrentPage - 1, authorsCatalogCurrentPage, authorsCatalogCurrentPage + 1, '...', totalPages]
  }

  const [expandedBoxes, setExpandedBoxes] = useState({})

  const toggleBoxExpand = (boxKey) => {
    setExpandedBoxes((prev) => ({
      ...prev,
      [boxKey]: !prev[boxKey]
    }))
  }

  const samplePrompts = [
    "feeling burnt out and need a warm, hopeful read",
    "a quiet, emotional story for a rainy night",
    "healing after heartbreak and finding yourself",
    "looking for clarity, purpose, and quiet wisdom"
  ]

  // Top 10 Top-Rated Recommendations from The Community
  const mostLikedCommunityBooks = [...communityPosts]
    .sort((a, b) => {
      const rA = userBookRatings[(a.book_title || '').trim().toLowerCase()] || a.average_rating || 0
      const rB = userBookRatings[(b.book_title || '').trim().toLowerCase()] || b.average_rating || 0
      if (rB !== rA) return rB - rA
      return (b.likes || 0) - (a.likes || 0)
    })
    .slice(0, 10)

  // Curated Literary Thoughts for Book Lovers
  const literaryQuotes = [
    {
      quote: "A reader lives a thousand lives before he dies. The man who never reads lives only one.",
      author: "George R.R. Martin"
    },
    {
      quote: "If you don’t like to read, you haven’t found the right book yet.",
      author: "J.K. Rowling"
    },
    {
      quote: "We read books to find out who we are.",
      author: "Ursula K. Le Guin"
    },
    {
      quote: "That is part of the beauty of all literature. You discover that your longings are universal longings, that you're not alone. You belong.",
      author: "F. Scott Fitzgerald"
    },
    {
      quote: "Reading gives us somewhere to go when we have to stay where we are.",
      author: "Mason Cooley"
    },
    {
      quote: "If there’s a book that you want to read, but it hasn’t been written yet, then you must write it.",
      author: "Toni Morrison"
    },
    {
      quote: "Think before you speak. Read before you think.",
      author: "Fran Lebowitz"
    }
  ]

  const [activeQuoteIdx, setActiveQuoteIdx] = useState(0)
  const [quoteFading, setQuoteFading] = useState(false)

  // Auto-rotate literary thoughts every 10s (comfortable reading duration)
  useEffect(() => {
    const timer = setInterval(() => {
      setQuoteFading(true)
      setTimeout(() => {
        setActiveQuoteIdx((prev) => (prev + 1) % literaryQuotes.length)
        setQuoteFading(false)
      }, 350)
    }, 10000)
    return () => clearInterval(timer)
  }, [literaryQuotes.length])

  const handleNextQuote = () => {
    setQuoteFading(true)
    setTimeout(() => {
      setActiveQuoteIdx((prev) => (prev + 1) % literaryQuotes.length)
      setQuoteFading(false)
    }, 280)
  }

  const handlePrevQuote = () => {
    setQuoteFading(true)
    setTimeout(() => {
      setActiveQuoteIdx((prev) => (prev - 1 + literaryQuotes.length) % literaryQuotes.length)
      setQuoteFading(false)
    }, 280)
  }

  // Check backend health on initial load
  useEffect(() => {
    checkHealth()
  }, [])

  // Sync saved books with browser localStorage
  useEffect(() => {
    try {
      localStorage.setItem('shelfknows_saved_books', JSON.stringify(savedBooks))
    } catch (err) {
      console.error("Failed to save to localStorage", err)
    }
  }, [savedBooks])

  // ================= SUPABASE AUTH & CLOUD SYNC =================
  const sanitizeArticlesForCloud = (list) => {
    if (!Array.isArray(list)) return []
    return list.slice(0, 50).map((a) => ({
      id: a.id,
      title: a.title,
      url: a.url,
      platform: a.platform || 'Substack',
      category: a.category || '',
      coverImage: a.coverImage && !String(a.coverImage).startsWith('data:') ? a.coverImage : '',
      date: a.date || ''
    }))
  }

  const syncUserCloudDataOnLogin = async (sessionUser) => {
    if (!sessionUser?.id) return
    let liveUser = sessionUser
    if (supabase) {
      try {
        const { data: userData, error: userErr } = await supabase.auth.getUser()
        if (!userErr && userData?.user) {
          liveUser = userData.user
          setUser(liveUser)
        }
      } catch { }
    }
    const userId = liveUser.id
    const meta = liveUser.user_metadata || {}
    const migratedKey = `shelfknows_cloud_synced_v2_${userId}`
    let alreadyMigrated = false
    try { alreadyMigrated = localStorage.getItem(migratedKey) === '1' } catch { }

    // 1. Fetch user's own Reading Room articles from Supabase table (if table exists)
    let tableArticles = []
    if (supabase) {
      try {
        const { data, error } = await supabase
          .from('reading_room_articles')
          .select('*')
          .eq('author_id', userId)
          .order('created_at', { ascending: false })
        if (!error && Array.isArray(data)) {
          tableArticles = data.map((row) => ({
            id: row.id,
            title: row.title,
            url: row.url,
            platform: row.platform || 'Substack',
            category: row.category || '',
            coverImage: row.cover_image || '/articles/article1.jpeg',
            date: row.date || ''
          }))
        }
      } catch { }
    }

    // 2. Read current localStorage values
    let localArticles = []
    let localQuotes = []
    let localStatus = {}
    let localRatings = {}
    try {
      const a = localStorage.getItem('shelfknows_user_articles_v2')
      if (a) localArticles = JSON.parse(a) || []
    } catch { }
    try {
      const q = localStorage.getItem('shelfknows_user_quotes_v2')
      if (q) localQuotes = JSON.parse(q) || []
    } catch { }
    try {
      const s = localStorage.getItem('shelfknows_shelf_books_status')
      if (s) localStatus = JSON.parse(s) || {}
    } catch { }
    try {
      const r = localStorage.getItem('shelfknows_user_book_ratings_v1')
      if (r) localRatings = JSON.parse(r) || {}
    } catch { }

    const remoteArticles = Array.isArray(meta.saved_user_articles) ? meta.saved_user_articles : null
    const remoteQuotes = Array.isArray(meta.saved_user_quotes) ? meta.saved_user_quotes : null
    const remoteStatus = meta.shelf_books_status && typeof meta.shelf_books_status === 'object' ? meta.shelf_books_status : null
    const remoteRatings = meta.user_book_ratings && typeof meta.user_book_ratings === 'object' ? meta.user_book_ratings : null

    const dedupeArticles = (items) => {
      const seen = new Set()
      const out = []
      for (const item of items) {
        if (!item || (!item.url && !item.id)) continue
        const key = (item.url || item.id).trim().toLowerCase()
        if (seen.has(key)) continue
        seen.add(key)
        out.push(item)
      }
      return out
    }

    const dedupeQuotes = (items) => {
      const seen = new Set()
      const out = []
      for (const item of items) {
        if (!item || !item.quote) continue
        const key = item.quote.trim().toLowerCase()
        if (seen.has(key)) continue
        seen.add(key)
        out.push(item)
      }
      return out
    }

    let nextArticles
    let nextQuotes
    let nextStatus
    let nextRatings
    let shouldPushCloud = false

    if (!alreadyMigrated) {
      // First-time sync on this device: merge remote + table + local so existing items upload to cloud
      nextArticles = dedupeArticles([...(remoteArticles || []), ...tableArticles, ...localArticles])
      const nonDefaultLocalQuotes = localQuotes.filter(
        (q) => q && q.id !== DEFAULT_USER_QUOTE.id && q.quote?.trim().toLowerCase() !== DEFAULT_USER_QUOTE.quote.toLowerCase()
      )
      if (remoteQuotes && remoteQuotes.length > 0) {
        nextQuotes = dedupeQuotes([...remoteQuotes, ...nonDefaultLocalQuotes])
      } else if (nonDefaultLocalQuotes.length > 0) {
        nextQuotes = dedupeQuotes([...localQuotes])
      } else {
        nextQuotes = localQuotes.length > 0 ? dedupeQuotes(localQuotes) : [DEFAULT_USER_QUOTE]
      }
      nextStatus = { ...(remoteStatus || {}), ...localStatus }
      nextRatings = { ...(remoteRatings || {}), ...localRatings }
      const hasLocalAdditions =
        nextArticles.length > (remoteArticles?.length || 0) ||
        nextQuotes.length > (remoteQuotes?.length || 0) ||
        Object.keys(localStatus).length > 0 ||
        Object.keys(localRatings).length > 0
      shouldPushCloud = hasLocalAdditions
      try { localStorage.setItem(migratedKey, '1') } catch { }
    } else {
      // Subsequent loads on already-synced device: cloud is source of truth
      nextArticles = remoteArticles !== null
        ? dedupeArticles([...remoteArticles, ...tableArticles])
        : dedupeArticles([...tableArticles, ...localArticles])
      nextQuotes = remoteQuotes !== null
        ? dedupeQuotes(remoteQuotes)
        : (localQuotes.length > 0 ? dedupeQuotes(localQuotes) : [DEFAULT_USER_QUOTE])
      nextStatus = remoteStatus !== null ? remoteStatus : localStatus
      nextRatings = remoteRatings !== null ? remoteRatings : localRatings
    }

    setUserArticles(nextArticles)
    setUserQuotes(nextQuotes)
    setShelfBooksStatus(nextStatus)
    setUserBookRatings(nextRatings)

    try {
      localStorage.setItem('shelfknows_user_articles_v2', JSON.stringify(nextArticles))
      localStorage.setItem('shelfknows_user_quotes_v2', JSON.stringify(nextQuotes))
      localStorage.setItem('shelfknows_shelf_books_status', JSON.stringify(nextStatus))
      localStorage.setItem('shelfknows_user_book_ratings_v1', JSON.stringify(nextRatings))
    } catch { }

    cloudSyncedUserIdRef.current = userId

    // Ensure public profiles table has this user's name & avatar_url for other visitors
    if (supabase && meta.avatar_url) {
      supabase
        .from('profiles')
        .update({
          full_name: meta.full_name || 'Reader',
          avatar_url: meta.avatar_url
        })
        .eq('id', userId)
        .then(() => { })
        .catch(() => { })
    }

    if (shouldPushCloud && supabase) {
      try {
        await supabase.auth.updateUser({
          data: {
            saved_user_articles: sanitizeArticlesForCloud(nextArticles),
            saved_user_quotes: nextQuotes.slice(0, 60),
            shelf_books_status: nextStatus,
            user_book_ratings: nextRatings
          }
        })
      } catch (syncErr) {
        console.warn('Cloud metadata sync warning:', syncErr)
      }
    }
  }

  const fetchProfile = async (userId) => {
    try {
      const { data, error } = await supabase
        .from('profiles')
        .select('*')
        .eq('id', userId)
        .single()
      if (!error && data) {
        setProfile(data)
      }
    } catch (err) {
      console.error('Error fetching profile:', err)
    }
  }

  const fetchUserSavedBooks = async (userId) => {
    try {
      const { data, error } = await supabase
        .from('user_saved_books')
        .select('*')
        .eq('user_id', userId)
        .order('created_at', { ascending: false })
      if (!error && data) {
        const mapped = data.map((b) => ({
          book_id: b.book_id,
          title: b.title,
          authors: b.authors,
          genres: b.genres,
          average_rating: b.average_rating,
          description: b.description,
          image_url: b.image_url
        }))
        setSavedBooks(mapped)
        localStorage.setItem('shelfknows_saved_books', JSON.stringify(mapped))
      }
    } catch (err) {
      console.error('Error fetching saved books:', err)
    }
  }

  const handleSaveProfile = async (e) => {
    if (e) e.preventDefault()
    setEditLoading(true)
    try {
      const cleanName = editName.trim() || 'Reader'
      const cleanHeadline = editHeadline.trim() || 'Reader'
      const cleanEmail = editEmail.trim().toLowerCase()

      // 1. Update Supabase Auth user_metadata & Email
      if (user) {
        try {
          const authPayload = {
            data: {
              full_name: cleanName,
              headline: cleanHeadline,
              bio: cleanHeadline,
              avatar_url: editPhoto
            }
          }
          if (cleanEmail && cleanEmail !== (user.email || '').toLowerCase()) {
            authPayload.email = cleanEmail
          }
          const { data: authData, error: authErr } = await supabase.auth.updateUser(authPayload)
          if (authErr) throw authErr
          if (authData?.user) {
            setUser(authData.user)
            if (cleanEmail) addKnownEmail(cleanEmail)
          }
        } catch (authErr) {
          console.warn('Could not update Supabase auth metadata:', authErr)
          if (cleanEmail && cleanEmail !== (user.email || '').toLowerCase()) {
            alert('Could not update email: ' + (authErr.message || 'Please check your email address.'))
          }
        }
      }

      // 2. Update Photo state and localStorage
      setUserPhoto(editPhoto)
      try {
        if (editPhoto) {
          localStorage.setItem('shelfknows_user_photo', editPhoto)
        } else {
          localStorage.removeItem('shelfknows_user_photo')
        }
      } catch (storageErr) {
        console.warn('Could not update photo in localStorage:', storageErr)
      }

      // 3. Update profiles table if available (use only existing schema columns)
      if (user?.id) {
        try {
          await supabase
            .from('profiles')
            .update({
              full_name: cleanName,
              bio: cleanHeadline,
              avatar_url: editPhoto
            })
            .eq('id', user.id)
        } catch (dbErr) {
          console.warn('Profiles table sync:', dbErr)
        }
      }

      setProfile(prev => ({
        ...(prev || {}),
        full_name: cleanName,
        headline: cleanHeadline,
        bio: cleanHeadline,
        avatar_url: editPhoto,
        email: cleanEmail || prev?.email || user?.email
      }))

      setShowEditProfileModal(false)
    } catch (err) {
      console.error('Failed to update profile:', err)
    } finally {
      setEditLoading(false)
    }
  }

  useEffect(() => {
    const searchParams = new URLSearchParams(window.location.search)
    const hashParams = new URLSearchParams(window.location.hash ? window.location.hash.replace(/^#/, '') : '')

    const tokenHash = searchParams.get('token_hash') || hashParams.get('token_hash')
    const type = searchParams.get('type') || hashParams.get('type')
    const code = searchParams.get('code') || hashParams.get('code')
    const errorDesc = searchParams.get('error_description') || hashParams.get('error_description')
    const errorCode = searchParams.get('error_code') || hashParams.get('error_code')

    // 1. If link has expired or error occurred
    if (errorDesc || errorCode) {
      const friendlyMsg = errorDesc
        ? decodeURIComponent(errorDesc.replace(/\+/g, ' '))
        : 'This reset link has expired or was already used. Please request a new link.'
      setAuthError(friendlyMsg)
      setAuthMode('forgot')
      setShowAuthModal(true)
      try {
        window.history.replaceState({}, document.title, window.location.pathname)
      } catch { }
      return
    }

    // 2. If token_hash is present (Supabase verifyOtp flow)
    if (tokenHash && (type === 'recovery' || type === 'email_change' || !type)) {
      supabase.auth.verifyOtp({ token_hash: tokenHash, type: type || 'recovery' }).then(({ data, error }) => {
        if (!error && data?.session) {
          setUser(data.session.user)
          setIsRecoveryFlow(true)
          setShowResetPasswordModal(true)
          try {
            window.history.replaceState({}, document.title, window.location.pathname)
          } catch { }
        } else if (error) {
          setAuthError(error.message || 'Reset link expired. Please request a new one.')
          setAuthMode('forgot')
          setShowAuthModal(true)
        }
      })
      return
    }

    // 3. If PKCE authorization code is present
    if (code) {
      supabase.auth.exchangeCodeForSession(code).then(({ data, error }) => {
        if (!error && data?.session) {
          setUser(data.session.user)
          setIsRecoveryFlow(true)
          setShowResetPasswordModal(true)
          try {
            window.history.replaceState({}, document.title, window.location.pathname)
          } catch { }
        } else if (error) {
          supabase.auth.getSession().then(({ data: sessData }) => {
            if (sessData?.session) {
              setIsRecoveryFlow(true)
              setShowResetPasswordModal(true)
            } else {
              setAuthError(error.message || 'Reset link expired. Please request a new one.')
              setAuthMode('forgot')
              setShowAuthModal(true)
            }
          })
        }
      })
      return
    }

    // 4. If hash has recovery or access_token
    const rawHash = window.location.hash || ''
    if (rawHash.includes('type=recovery') || rawHash.includes('access_token')) {
      setIsRecoveryFlow(true)
      setShowResetPasswordModal(true)
    }

    // 5. Existing active session check
    supabase.auth.getSession().then(({ data: { session } }) => {
      if (session?.user) {
        setUser(session.user)
        if (session.user.email) {
          addKnownEmail(session.user.email)
        }
        const metaAvatar = session.user.user_metadata?.avatar_url
        if (metaAvatar) {
          setUserPhoto(metaAvatar)
          try { localStorage.setItem('shelfknows_user_photo', metaAvatar) } catch { }
        } else {
          try {
            const localPhoto = localStorage.getItem('shelfknows_user_photo')
            if (localPhoto) setUserPhoto(localPhoto)
          } catch { }
        }
        fetchProfile(session.user.id)
        fetchUserSavedBooks(session.user.id)
        if (event !== 'USER_UPDATED') {
          syncUserCloudDataOnLogin(session.user)
        }

        // Check AMR for recovery session
        const isRecoveryAmr = session.user.amr?.some((item) => item.method === 'recovery')
        if (isRecoveryAmr) {
          setIsRecoveryFlow(true)
          setShowResetPasswordModal(true)
        }
      }
    })

    const { data: { subscription } } = supabase.auth.onAuthStateChange((event, session) => {
      const isRecoveryAmr = session?.user?.amr?.some((item) => item.method === 'recovery')
      if (event === 'PASSWORD_RECOVERY' || (event === 'SIGNED_IN' && isRecoveryAmr)) {
        setIsRecoveryFlow(true)
        setShowResetPasswordModal(true)
      }
      if (session?.user) {
        setUser(session.user)
        if (session.user.email) {
          addKnownEmail(session.user.email)
        }
        const metaAvatar = session.user.user_metadata?.avatar_url
        if (metaAvatar) {
          setUserPhoto(metaAvatar)
          try { localStorage.setItem('shelfknows_user_photo', metaAvatar) } catch { }
        }
        fetchProfile(session.user.id)
        fetchUserSavedBooks(session.user.id)
        if (event !== 'USER_UPDATED') {
          syncUserCloudDataOnLogin(session.user)
        }
      } else {
        cloudSyncedUserIdRef.current = null
        setUser(null)
        setProfile(null)
      }
    })

    const handleClickOutside = (e) => {
      if (profileDropdownRef.current && !profileDropdownRef.current.contains(e.target)) {
        setProfileDropdownOpen(false)
      }
      if (!e.target.closest || !e.target.closest('.profile-status-dropdown-wrap')) {
        setOpenStatusMenuBook(null)
      }
    }
    document.addEventListener('mousedown', handleClickOutside)

    return () => {
      subscription.unsubscribe()
      document.removeEventListener('mousedown', handleClickOutside)
    }
  }, [])

  // Auto-sync userArticles, userQuotes, shelfBooksStatus, and userBookRatings to Supabase user_metadata
  useEffect(() => {
    if (!supabase || !user?.id || cloudSyncedUserIdRef.current !== user.id) return
    const timer = setTimeout(() => {
      supabase.auth.updateUser({
        data: {
          saved_user_articles: sanitizeArticlesForCloud(userArticles),
          saved_user_quotes: Array.isArray(userQuotes) ? userQuotes.slice(0, 60) : [],
          shelf_books_status: shelfBooksStatus || {},
          user_book_ratings: userBookRatings || {}
        }
      }).catch((err) => console.warn('Cloud auto-sync warning:', err))
    }, 450)
    return () => clearTimeout(timer)
  }, [user?.id, userArticles, userQuotes, shelfBooksStatus, userBookRatings])

  const handleSignOut = async () => {
    cloudSyncedUserIdRef.current = null
    await supabase.auth.signOut()
    setUser(null)
    setProfile(null)
    setUserPhoto(null)
    setSavedBooks([])
    setUserArticles([])
    setUserQuotes([DEFAULT_USER_QUOTE])
    setShelfBooksStatus({})
    setUserBookRatings({})
    try {
      localStorage.removeItem('shelfknows_saved_books')
      localStorage.removeItem('shelfknows_user_photo')
      localStorage.removeItem('shelfknows_user_articles_v2')
      localStorage.removeItem('shelfknows_user_quotes_v2')
      localStorage.removeItem('shelfknows_shelf_books_status')
      localStorage.removeItem('shelfknows_user_book_ratings_v1')
    } catch { }
    setProfileDropdownOpen(false)
  }

  // ==============================================================
  const handleSignIn = async (e) => {
    if (e) e.preventDefault()
    setAuthLoading(true)
    setAuthError(null)
    try {
      const { data, error } = await supabase.auth.signInWithPassword({
        email: authEmail,
        password: authPassword
      })
      if (error) throw error
      addKnownEmail(authEmail)
      setShowAuthModal(false)
      setAuthEmail('')
      setAuthPassword('')
    } catch (err) {
      const msg = err.message || ''
      if (msg.toLowerCase().includes('credential') || msg.toLowerCase().includes('invalid')) {
        setAuthError('Incorrect email or password.')
      } else {
        setAuthError(msg || 'Failed to sign in. Please try again.')
      }
    } finally {
      setAuthLoading(false)
    }
  }

  const handleSignUp = async (e) => {
    if (e) e.preventDefault()
    setAuthLoading(true)
    setAuthError(null)
    setAuthSuccessMsg(null)
    try {
      const { data, error } = await supabase.auth.signUp({
        email: authEmail,
        password: authPassword,
        options: {
          data: {
            full_name: authFullName || 'Reader',
            headline: authHeadline.trim() || 'Reader'
          }
        }
      })
      if (error) throw error
      addKnownEmail(authEmail)
      if (data?.session) {
        setShowAuthModal(false)
        setAuthEmail('')
        setAuthPassword('')
        setAuthFullName('')
        setAuthHeadline('')
      } else {
        setAuthSuccessMsg('Account created successfully! You can now sign in.')
      }
    } catch (err) {
      const msg = err.message || ''
      if (msg.toLowerCase().includes('already registered') || msg.toLowerCase().includes('already exists') || err.code === 'user_already_exists') {
        addKnownEmail(authEmail)
        setAuthError('User already registered')
      } else {
        setAuthError(msg || 'Failed to create account.')
      }
    } finally {
      setAuthLoading(false)
    }
  }

  const handleForgotPassword = async (e) => {
    if (e) e.preventDefault()
    if (!authEmail.trim()) {
      setAuthError('Please enter your registered email address.')
      return
    }
    setAuthLoading(true)
    setAuthError(null)
    setAuthSuccessMsg(null)
    try {
      const { error } = await supabase.auth.resetPasswordForEmail(authEmail.trim(), {
        redirectTo: window.location.origin
      })
      if (error) throw error
      setAuthSuccessMsg(`Password reset link sent to ${authEmail.trim()}! Please check your email inbox (and spam folder).`)
    } catch (err) {
      setAuthError(err.message || 'Failed to send password reset link. Please try again.')
    } finally {
      setAuthLoading(false)
    }
  }

  const handleSendResetEmailFromModal = async (e) => {
    if (e) e.preventDefault()
    const targetEmail = resetEmailInput.trim() || user?.email || authEmail
    if (!targetEmail) {
      setResetPasswordError('Please enter your registered email address.')
      return
    }
    setResetPasswordLoading(true)
    setResetPasswordError(null)
    try {
      const { error } = await supabase.auth.resetPasswordForEmail(targetEmail, {
        redirectTo: window.location.origin
      })
      if (error) throw error
      setResetLinkSentMsg(`Password reset link sent to ${targetEmail}! Please check your email inbox (and spam folder).`)
    } catch (err) {
      setResetPasswordError(err.message || 'Could not send reset email. Please try again.')
    } finally {
      setResetPasswordLoading(false)
    }
  }

  const handleUpdatePassword = async (e) => {
    if (e) e.preventDefault()
    setResetPasswordError(null)
    setResetLinkSentMsg(null)

    // For logged-in users changing password via Profile, verify current password first
    if (!isRecoveryFlow && user?.email) {
      if (!currentPassword) {
        setResetPasswordError('Please enter your current password.')
        return
      }
      setResetPasswordLoading(true)
      try {
        const { error: verifyErr } = await supabase.auth.signInWithPassword({
          email: user.email,
          password: currentPassword
        })
        if (verifyErr) {
          setResetPasswordError('Incorrect current password. If you forgot it, click "Forgot password?" above.')
          setResetPasswordLoading(false)
          return
        }
      } catch (err) {
        setResetPasswordError('Could not verify current password. Please try again.')
        setResetPasswordLoading(false)
        return
      }
    }

    if (newPassword.length < 6) {
      setResetPasswordError('New password must be at least 6 characters long.')
      setResetPasswordLoading(false)
      return
    }
    if (newPassword !== confirmPassword) {
      setResetPasswordError('Passwords do not match. Please re-enter.')
      setResetPasswordLoading(false)
      return
    }
    setResetPasswordLoading(true)
    try {
      const { error } = await supabase.auth.updateUser({ password: newPassword })
      if (error) throw error
      setResetPasswordSuccess(true)
      try {
        window.history.replaceState({}, document.title, window.location.pathname)
      } catch { }
      setTimeout(() => {
        setShowResetPasswordModal(false)
        setResetPasswordSuccess(false)
        setCurrentPassword('')
        setNewPassword('')
        setConfirmPassword('')
        setResetLinkSentMsg(null)
      }, 2500)
    } catch (err) {
      setResetPasswordError(err.message || 'Failed to update password. Please try again.')
    } finally {
      setResetPasswordLoading(false)
    }
  }

  const checkHealth = async () => {
    try {
      const res = await fetch(`${API_BASE_URL}/health`)
      if (res.ok) {
        const data = await res.json()
        setBackendOnline(data.models_loaded)
      } else {
        setBackendOnline(false)
      }
    } catch {
      setBackendOnline(false)
    }
  }

  // Authors Showcase Data Fetching
  const fetchPopularAuthors = async (q = '') => {
    setLoadingAuthors(true)
    try {
      const url = q.trim()
        ? `${API_BASE_URL}/api/authors/popular?q=${encodeURIComponent(q.trim())}&limit=80`
        : `${API_BASE_URL}/api/authors/popular?limit=80`
      const res = await fetch(url)
      if (res.ok) {
        const data = await res.json()
        setPopularAuthors(data.authors || [])
        setAuthorsCatalogCurrentPage(1)
      }
    } catch (err) {
      console.error("Failed to fetch authors:", err)
    } finally {
      setLoadingAuthors(false)
    }
  }

  const handleSelectAuthor = async (authorName) => {
    setSelectedAuthor(authorName)
    setAuthorCurrentPage(1)
    setLoadingAuthorBooks(true)
    setAuthorBooks([])
    setAuthorTotalAvailable(0)
    setAuthorProfileStats(null)
    try {
      const res = await fetch(`${API_BASE_URL}/api/authors/books?author=${encodeURIComponent(authorName)}&limit=500`)
      if (res.ok) {
        const data = await res.json()
        const sortedAuthorBooks = (data.books || []).slice().sort((a, b) => {
          return (Number(b.average_rating) || 0) - (Number(a.average_rating) || 0)
        })
        setAuthorBooks(sortedAuthorBooks)
        setAuthorTotalAvailable(data.total_available || sortedAuthorBooks.length)
        setAuthorProfileStats({
          total_ratings: data.total_ratings ?? null,
          avg_rating: data.avg_rating ?? null,
          top_genres: Array.isArray(data.top_genres) ? data.top_genres : null,
        })
      }
    } catch (err) {
      console.error("Failed to fetch author books:", err)
    } finally {
      setLoadingAuthorBooks(false)
    }
  }

  const getAuthorInitials = (name) => {
    if (!name) return 'A'
    const parts = name.trim().split(/\s+/)
    if (parts.length === 1) return parts[0].substring(0, 2).toUpperCase()
    return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase()
  }

  const renderFormattedText = (text) => {
    if (!text) return ''
    const parts = text.split(/(\*\*[^*]+\*\*|\*[^*]+\*)/g)
    return parts.map((part, i) => {
      if (part.startsWith('**') && part.endsWith('**')) {
        return <strong key={i} style={{ color: 'var(--forest-deep)', fontWeight: 700 }}>{part.slice(2, -2)}</strong>
      }
      if (part.startsWith('*') && part.endsWith('*')) {
        return <em key={i}>{part.slice(1, -1)}</em>
      }
      return part
    })
  }

  // Load popular authors whenever Authors page opens
  useEffect(() => {
    if (currentPage === 'authors' && popularAuthors.length === 0) {
      fetchPopularAuthors()
    }
  }, [currentPage])

  // Live search debounced when typing author name on Authors page
  useEffect(() => {
    if (currentPage !== 'authors') return
    const timer = setTimeout(() => {
      fetchPopularAuthors(authorSearchQuery)
    }, 280)
    return () => clearTimeout(timer)
  }, [authorSearchQuery, currentPage])

  useEffect(() => {
    const titles = savedBooks.map((b) => b.title).filter(Boolean)
    if (titles.length === 0) {
      hasFetchedShelfPicksRef.current = false
      setShelfTailoredBooks([])
      return
    }
    if (hasFetchedShelfPicksRef.current) {
      return
    }
    hasFetchedShelfPicksRef.current = true
    let cancelled = false
    try {
      const cached = localStorage.getItem('shelfknows_shelf_picks_cache_v1')
      if (cached) {
        const parsed = JSON.parse(cached)
        if (Array.isArray(parsed) && parsed.length > 0) {
          setShelfTailoredBooks(parsed)
        }
      }
    } catch { }

    const fetchShelfPicks = async (attempt = 0) => {
      if (attempt === 0) setShelfTailoredLoading(true)
      try {
        const res = await fetch(`${API_BASE_URL}/api/recommend-for-shelf`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ shelf_titles: titles, top_k: 5 })
        })
        if ((res.status === 502 || res.status === 503) && attempt < 3 && !cancelled) {
          setTimeout(() => fetchShelfPicks(attempt + 1), 3500)
          return
        }
        if (!res.ok) return
        const data = await res.json()
        if (!cancelled) {
          const recs = data.recommendations || []
          setShelfTailoredBooks(recs)
          try {
            localStorage.setItem('shelfknows_shelf_picks_cache_v1', JSON.stringify(recs))
          } catch { }
        }
      } catch (err) {
        console.error('Failed to fetch shelf-tailored picks:', err)
      } finally {
        if (!cancelled) setShelfTailoredLoading(false)
      }
    }
    fetchShelfPicks()
    return () => { cancelled = true }
  }, [savedBooks])

  const handleAskAiAboutBook = async (book, contextQuery = '') => {
    const key = getBookKey(book)
    if (!key) return
    if (askAiResults[key]) {
      setAskAiOpenKeys((prev) => ({ ...prev, [key]: !prev[key] }))
      return
    }
    setAskAiLoadingKey(key)
    setAskAiOpenKeys((prev) => ({ ...prev, [key]: true }))
    try {
      const res = await fetch(`${API_BASE_URL}/api/ask-ai`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          title: book.title || '',
          authors: book.authors || '',
          genres: book.genres || '',
          description: book.description || '',
          query: contextQuery || query || '',
          shelf_titles: savedBooks.map((b) => b.title).filter(Boolean)
        })
      })
      if (!res.ok) throw new Error(`Server returned ${res.status}`)
      const data = await res.json()
      setAskAiResults((prev) => ({
        ...prev,
        [key]: { answer: data.answer, powered_by: data.powered_by }
      }))
    } catch (err) {
      console.error('Ask AI error:', err)
      setAskAiResults((prev) => ({
        ...prev,
        [key]: {
          answer: `If you enjoy ${(book.genres || 'thoughtful').split(',')[0].trim().toLowerCase()} reads, '${book.title}' is a rewarding pick worth exploring.`,
          powered_by: 'fallback'
        }
      }))
    } finally {
      setAskAiLoadingKey((curr) => (curr === key ? null : curr))
    }
  }

  const renderEditorialBookCard = (book, idx, keyPrefix = 'rec', returnPage = 'home') => {
    const saved = isBookSaved(book)
    const bookKey = getBookKey(book)
    const aiState = askAiResults[bookKey]
    const isAiLoading = askAiLoadingKey === bookKey
    const isAiOpen = Boolean(askAiOpenKeys[bookKey])
    const contextHint = keyPrefix === 'rec' ? query : ''
    return (
      <div
        key={`${keyPrefix}_${book.book_id || idx}`}
        className="book-card-atelier"
      >
        {/* Top Cover Image */}
        <div
          className="card-top-cover-wrap"
          onClick={() => openBookDetailPage(book, returnPage)}
          style={{ cursor: 'pointer' }}
          title={`View details for ${book.title}`}
        >
          {book.image_url ? (
            <img
              src={book.image_url}
              alt={book.title}
              className="card-cover-image"
              onError={(e) => {
                e.target.style.display = 'none';
                e.target.nextSibling.style.display = 'flex';
              }}
            />
          ) : null}
          <div
            className="card-cover-fallback"
            style={{ display: book.image_url ? 'none' : 'flex' }}
          >
            {book.title}
          </div>
          <div className="community-cover-spine-crease" />
        </div>

        {/* Body Content */}
        <div className="card-body-atelier">
          <h3
            className="card-book-title card-book-title-link"
            onClick={() => openBookDetailPage(book, returnPage)}
            title={`View details for ${book.title}`}
          >
            {book.title}
          </h3>
          <div className="card-book-author">
            <div>By {book.authors || 'Unknown Author'}</div>
            {formatBookMetaLine(book) && (
              <div style={{ fontSize: '0.84rem', fontWeight: 500, marginTop: '0.22rem' }}>
                {formatBookMetaLine(book)}
              </div>
            )}
            {(() => {
              const ratingNum = book.average_rating ? Number(book.average_rating) : 4.0
              const filled = Math.round(ratingNum)
              return (
                <div className="book-inline-rating-row">
                  <span className="book-inline-stars" aria-label={`Rated ${ratingNum.toFixed(2)} out of 5`}>
                    {[1, 2, 3, 4, 5].map((i) => (
                      <span key={i} className={i <= filled ? 'book-detail-star-filled' : 'book-detail-star-empty'}>
                        ★
                      </span>
                    ))}
                  </span>
                  <span className="book-inline-rating-score">{ratingNum.toFixed(2)}</span>
                  {book.ratings_count ? (
                    <span className="book-inline-rating-count">
                      ({Number(book.ratings_count).toLocaleString()} ratings)
                    </span>
                  ) : null}
                </div>
              )
            })()}
          </div>

          {/* Inline Card Action Buttons */}
          <div className="card-actions-row">
            <ShelfSaveButton
              book={book}
              saved={saved}
              onToggle={toggleSaveBook}
            />

            <button
              className="btn-card-action btn-discover-more"
              onClick={(e) => {
                e.stopPropagation()
                const nextQ = `books like ${book.title}`
                setQuery(nextQ)
                handleSearch(nextQ)
              }}
            >
              Discover More Like This
            </button>
          </div>

          <BookCardFooter
            book={book}
            userRating={userBookRatings[getBookKey(book)] || 0}
            onRate={handleRateBook}
          />
        </div>
      </div>
    )
  }

  const handleSearch = async (searchQuery = query, customTopK = topK) => {
    const trimmed = searchQuery.trim()
    const targetTopK = Number(customTopK) || 5
    if (!trimmed) return

    if (currentPage !== 'home') {
      navigateTo('home')
    }

    setLoading(true)
    setError(null)

    // Smooth scroll down to recommendations
    setTimeout(() => {
      const el = document.getElementById('curated-results-shelf')
      if (el) el.scrollIntoView({ behavior: 'smooth' })
    }, 100)

    try {
      const response = await fetch(`${API_BASE_URL}/api/recommend`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          query: trimmed,
          top_k: targetTopK,
          rerank: rerank
        })
      })

      if (!response.ok) {
        throw new Error(`Server returned status: ${response.status}`)
      }

      const data = await response.json()
      const sortedRecommendations = (data.recommendations || []).slice().sort((a, b) => (Number(b.average_rating) || 0) - (Number(a.average_rating) || 0))
      setBooks(sortedRecommendations)
      setLatency(data.latency_ms)
      setLastSearchedQuery(trimmed)
      setLastSearchedTopK(targetTopK)
    } catch (err) {
      setError("Unable to connect to ShelfKnows AI Engine. Please check your connection or try again in a moment.")
      console.error(err)
    } finally {
      setLoading(false)
    }
  }

  const onChipClick = (sample) => {
    setQuery(sample)
    handleSearch(sample)
  }

  const toggleSaveBook = async (book, e) => {
    if (e) e.stopPropagation()

    // 1. If user is not logged in, prompt sign in modal
    if (!user) {
      setAuthMode('signin')
      setAuthError('Please sign in or create an account to save books to your personal shelf.')
      setShowAuthModal(true)
      return
    }

    const targetTitle = (book?.title || book?.book_title || '').trim()
    if (!targetTitle) return
    const exists = savedBooks.some((b) => (b.title || '').trim().toLowerCase() === targetTitle.toLowerCase())

    if (exists) {
      // Instant optimistic UI update
      setSavedBooks((prev) => prev.filter((b) => (b.title || '').trim().toLowerCase() !== targetTitle.toLowerCase()))
      try {
        await supabase
          .from('user_saved_books')
          .delete()
          .eq('user_id', user.id)
          .eq('title', targetTitle)
      } catch (err) {
        console.error('Failed to remove book from Supabase:', err)
      }
    } else {
      const bookToSave = {
        title: targetTitle,
        authors: book.authors || book.book_author || 'Unknown Author',
        genres: book.genres || book.genre || '',
        average_rating: book.average_rating ? Number(book.average_rating) : 4.5,
        description: book.description || book.why_loved || '',
        image_url: book.image_url || book.book_cover || ''
      }
      // Instant optimistic UI update
      setSavedBooks((prev) => [...prev, bookToSave])
      try {
        await supabase.from('user_saved_books').insert([
          {
            user_id: user.id,
            book_id: String(book.book_id || book.id || targetTitle),
            title: targetTitle,
            authors: bookToSave.authors,
            genres: bookToSave.genres,
            average_rating: bookToSave.average_rating,
            description: bookToSave.description,
            image_url: bookToSave.image_url
          }
        ])
      } catch (err) {
        console.error('Failed to save book to Supabase:', err)
      }
    }
  }

  const isBookSaved = (book) => {
    if (!book) return false
    const t = (book.title || book.book_title || '').trim().toLowerCase()
    return savedBooks.some((b) => (b.title || '').trim().toLowerCase() === t)
  }

  const getBookKey = (book) => (book?.title || book?.book_title || '').trim().toLowerCase()

  const getBookReadingStatus = (book) => {
    const key = getBookKey(book)
    return (key && readingStatusMap[key]) || 'Want to Read'
  }

  const handleSelectReadingStatus = (book, status) => {
    const key = getBookKey(book)
    if (!key) return
    setReadingStatusMap((prev) => {
      const next = { ...prev, [key]: status }
      try {
        localStorage.setItem('shelfknows_reading_status_v1', JSON.stringify(next))
      } catch { }
      return next
    })
  }

  const handleRateBook = (book, stars) => {
    if (!requireAuthPrompt('Please sign in or create an account to rate books.')) return
    const key = getBookKey(book)
    if (!key) return
    setUserBookRatings((prev) => {
      const next = { ...prev, [key]: prev[key] === stars ? 0 : stars }
      try {
        localStorage.setItem('shelfknows_user_book_ratings_v1', JSON.stringify(next))
      } catch { }
      return next
    })
  }

  const renderThoughtsThread = (post, inputPrefix = 'comment-input') => {
    if (!openComments[post.id]) return null
    const inputId = `${inputPrefix}-${post.id}`
    return (
      <div className="community-comments-thread">
        {post.comments && post.comments.length > 0 ? (() => {
          const { topLevel, repliesByParent } = getCommentThreads(post.comments)
          return (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '0.4rem' }}>
              {topLevel.map((comment) => (
                <div key={comment.id}>
                  <div className="community-comment-row">
                    <UserAvatar
                      src={getCommentAvatar(comment)}
                      name={comment.author_name || comment.author || 'Reader'}
                      size={32}
                      className="community-comment-avatar-img"
                    />
                    <div className="community-comment-content">
                      <div style={{ fontSize: '0.9rem', lineHeight: 1.55, color: 'var(--text-dark)' }}>
                        <span style={{ fontWeight: 700, color: 'var(--forest-deep)', marginRight: '0.45rem' }}>
                          {comment.author_name || comment.author || 'Reader'}
                        </span>
                        {comment.text || comment.content}
                      </div>
                      <div className="community-comment-meta">
                        <span>{comment.date || 'Recently'}</span>
                        <button
                          type="button"
                          className="community-reply-btn"
                          onClick={() => {
                            setReplyingTo((prev) => ({ ...prev, [post.id]: { id: comment.id, name: comment.author_name || comment.author || 'Reader' } }))
                            setCommentInputs((prev) => ({
                              ...prev,
                              [post.id]: `@${comment.author_name || comment.author || 'Reader'} `
                            }))
                            const inputEl = document.getElementById(inputId)
                            if (inputEl) inputEl.focus()
                          }}
                        >
                          Reply
                        </button>
                        {canDeleteComment(post, comment) && (
                          <button
                            type="button"
                            className="community-delete-btn"
                            onClick={() => handleDeleteComment(post.id, comment.id)}
                          >
                            Delete
                          </button>
                        )}
                      </div>
                    </div>
                  </div>

                  {repliesByParent[comment.id] && repliesByParent[comment.id].map((reply) => (
                    <div key={reply.id} className="community-comment-row reply-nested">
                      <UserAvatar
                        src={getCommentAvatar(reply)}
                        name={reply.author_name || reply.author || 'Reader'}
                        size={25}
                        className="community-comment-avatar-img reply-avatar-img"
                      />
                      <div className="community-comment-content">
                        <div style={{ fontSize: '0.88rem', lineHeight: 1.55, color: 'var(--text-dark)' }}>
                          <span style={{ fontWeight: 700, color: 'var(--forest-deep)', marginRight: '0.45rem' }}>
                            {reply.author_name || reply.author || 'Reader'}
                          </span>
                          {reply.text || reply.content}
                        </div>
                        <div className="community-comment-meta">
                          <span>{reply.date || 'Recently'}</span>
                          <button
                            type="button"
                            className="community-reply-btn"
                            onClick={() => {
                              setReplyingTo((prev) => ({ ...prev, [post.id]: { id: comment.id, name: reply.author_name || reply.author || 'Reader' } }))
                              setCommentInputs((prev) => ({
                                ...prev,
                                [post.id]: `@${reply.author_name || reply.author || 'Reader'} `
                              }))
                              const inputEl = document.getElementById(inputId)
                              if (inputEl) inputEl.focus()
                            }}
                          >
                            Reply
                          </button>
                          {canDeleteComment(post, reply) && (
                            <button
                              type="button"
                              className="community-delete-btn"
                              onClick={() => handleDeleteComment(post.id, reply.id)}
                            >
                              Delete
                            </button>
                          )}
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              ))}
            </div>
          )
        })() : (
          <p style={{ fontSize: '0.88rem', color: 'var(--text-muted)', fontStyle: 'italic', margin: '0.4rem 0 0.8rem 0' }}>
            No thoughts shared yet. Be the first to share one!
          </p>
        )}

        {replyingTo[post.id] && (
          <div style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            padding: '0.35rem 0.85rem',
            background: 'rgba(18, 30, 23, 0.05)',
            borderRadius: '10px',
            fontSize: '0.78rem',
            color: 'var(--forest-deep)',
            marginTop: '0.8rem',
            marginBottom: '-0.4rem'
          }}>
            <span>Replying to <strong>@{replyingTo[post.id]?.name || 'Reader'}</strong></span>
            <button
              type="button"
              onClick={() => {
                setReplyingTo((prev) => ({ ...prev, [post.id]: null }))
                setCommentInputs((prev) => ({ ...prev, [post.id]: '' }))
              }}
              style={{
                background: 'none',
                border: 'none',
                cursor: 'pointer',
                fontSize: '0.82rem',
                fontWeight: 700,
                color: 'var(--text-muted)'
              }}
            >
              ✕ Cancel
            </button>
          </div>
        )}

        <form
          onSubmit={(e) => handleAddComment(post.id, e)}
          className="community-input-bar"
        >
          <UserAvatar
            src={userPhoto}
            name={profile?.full_name || user?.user_metadata?.full_name || (user ? 'Reader' : 'Simran Chaudhary')}
            size={28}
            style={{ marginRight: '0.65rem' }}
          />
          <input
            id={inputId}
            type="text"
            required
            placeholder={`Add a thought on "${post.book_title}"...`}
            value={commentInputs[post.id] || ''}
            onChange={(e) => setCommentInputs((prev) => ({ ...prev, [post.id]: e.target.value }))}
            className="community-input-field"
          />
          <button type="submit" className="community-post-btn">
            Post
          </button>
        </form>
      </div>
    )
  }

  const scrollToSection = (id) => {
    const el = document.getElementById(id)
    if (el) el.scrollIntoView({ behavior: 'smooth' })
  }

  return (
    <div className="atelier-root">
      {/* 1. Main Navigation Bar (Clean Transparent Floating Bar) */}
      <header className="navbar-main">
        <div className="nav-brand-group" onClick={() => navigateTo('home')} style={{ cursor: 'pointer' }}>
          <img src="/logo.png" alt="ShelfKnows Logo" className="brand-logo-img" />
        </div>

        {/* Center Menu Links (Hidden on Profile, replaced with clean Back to Home button) */}
        {currentPage === 'profile' ? (
          <div className="nav-profile-back-wrap">
            <button
              className="btn-nav-back-home"
              onClick={() => navigateTo('home')}
            >
              <span>←</span>
              <span>Back to Home</span>
            </button>
          </div>
        ) : (
          <ul className="nav-menu-links">
            <li className="nav-link-item">
              <button className={`nav-btn ${currentPage === 'home' ? 'active' : ''}`} onClick={() => navigateTo('home')}>
                Home
              </button>
            </li>


            <li className="nav-link-item">
              <button className={`nav-btn ${currentPage === 'authors' ? 'active' : ''}`} onClick={() => navigateTo('authors')}>
                Authors
              </button>
            </li>

            <li className="nav-link-item">
              <button className={`nav-btn ${currentPage === 'articles' ? 'active' : ''}`} onClick={() => navigateTo('articles')}>
                Reading Room
              </button>
            </li>

            <li className="nav-link-item">
              <button className={`nav-btn ${currentPage === 'community' ? 'active' : ''}`} onClick={() => navigateTo('community')}>
                Community
              </button>
            </li>

            <li className="nav-link-item">
              <button className={`nav-btn ${currentPage === 'about' ? 'active' : ''}`} onClick={() => navigateTo('about')}>
                About ShelfKnows
              </button>
            </li>
          </ul>
        )}

        {/* Right Actions */}
        <div className="nav-actions-group">
          {!user ? (
            <button
              className="nav-btn"
              style={{
                background: 'var(--forest-deep)',
                color: '#FFFFFF',
                padding: '0.45rem 1.2rem',
                borderRadius: '9999px',
                fontSize: '0.84rem',
                fontWeight: 700,
                letterSpacing: '0.04em',
                cursor: 'pointer',
                border: 'none',
                transition: 'all 0.2s ease',
                display: 'inline-flex',
                alignItems: 'center',
                gap: '0.4rem',
                boxShadow: 'var(--shadow-sm)'
              }}
              onClick={() => {
                setAuthMode('signin')
                setShowAuthModal(true)
              }}
            >
              <span>Sign In</span>
            </button>
          ) : (
            <div ref={profileDropdownRef} style={{ position: 'relative' }}>
              <button
                onClick={() => setProfileDropdownOpen(!profileDropdownOpen)}
                title={profile?.full_name || user?.user_metadata?.full_name || 'Reader Profile'}
                style={{
                  width: '46px',
                  height: '46px',
                  borderRadius: '50%',
                  background: 'transparent',
                  border: '1.5px solid var(--forest-deep)',
                  padding: '3px',
                  boxSizing: 'border-box',
                  cursor: 'pointer',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  overflow: 'hidden',
                  transition: 'all 0.2s ease',
                  flexShrink: 0,
                  boxShadow: profileDropdownOpen ? '0 0 0 2px rgba(27, 67, 50, 0.2)' : '0 2px 8px rgba(0,0,0,0.06)'
                }}
                onMouseEnter={(e) => {
                  e.currentTarget.style.transform = 'scale(1.05)'
                }}
                onMouseLeave={(e) => {
                  e.currentTarget.style.transform = 'scale(1)'
                }}
              >
                <UserAvatar
                  src={userPhoto}
                  name={profile?.full_name || user?.user_metadata?.full_name || (user ? 'Reader' : 'Simran Chaudhary')}
                  size={36}
                  style={{ width: '100%', height: '100%' }}
                />
              </button>

              {/* Profile Dropdown Menu */}
              {profileDropdownOpen && (
                <div style={{
                  position: 'absolute',
                  top: 'calc(100% + 8px)',
                  right: 0,
                  background: 'var(--bg-surface)',
                  border: '1.5px solid var(--border-warm)',
                  borderRadius: '16px',
                  boxShadow: 'var(--shadow-lg)',
                  width: '240px',
                  padding: '0.5rem',
                  zIndex: 1000,
                  display: 'flex',
                  flexDirection: 'column',
                  gap: '0.2rem'
                }}>
                  <div style={{ padding: '0.65rem 0.85rem', borderBottom: '1px solid var(--border-warm)', marginBottom: '0.3rem' }}>
                    <div style={{ fontSize: '0.72rem', color: 'var(--text-muted)', textTransform: 'uppercase', letterSpacing: '0.08em', fontWeight: 600 }}>Signed In As</div>
                    <div style={{ fontSize: '0.92rem', color: 'var(--forest-deep)', fontWeight: 600, marginTop: '0.15rem' }}>
                      {profile?.full_name || user?.user_metadata?.full_name || 'Reader'}
                    </div>
                    <div style={{ fontSize: '0.78rem', color: 'var(--text-muted)', textOverflow: 'ellipsis', overflow: 'hidden', whiteSpace: 'nowrap', marginTop: '0.1rem' }}>
                      {user?.email}
                    </div>
                  </div>

                  <button
                    onClick={() => {
                      navigateTo('profile')
                      setProfileDropdownOpen(false)
                    }}
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      width: '100%',
                      padding: '0.65rem 0.85rem',
                      background: 'transparent',
                      border: 'none',
                      borderRadius: '10px',
                      color: 'var(--text-dark)',
                      fontSize: '0.88rem',
                      fontWeight: 500,
                      cursor: 'pointer',
                      textAlign: 'left',
                      whiteSpace: 'nowrap',
                      transition: 'background 0.15s ease'
                    }}
                    onMouseEnter={(e) => e.currentTarget.style.background = 'var(--bg-surface-soft)'}
                    onMouseLeave={(e) => e.currentTarget.style.background = 'transparent'}
                  >
                    <span>View full profile</span>
                  </button>

                  <div style={{ height: '1px', background: 'var(--border-warm)', margin: '0.3rem 0' }} />

                  <button
                    onClick={handleSignOut}
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      width: '100%',
                      padding: '0.65rem 0.85rem',
                      background: 'transparent',
                      border: 'none',
                      borderRadius: '10px',
                      color: '#DC2626',
                      fontSize: '0.88rem',
                      fontWeight: 400,
                      cursor: 'pointer',
                      textAlign: 'left',
                      whiteSpace: 'nowrap',
                      transition: 'background 0.15s ease'
                    }}
                    onMouseEnter={(e) => e.currentTarget.style.background = '#FEE2E2'}
                    onMouseLeave={(e) => e.currentTarget.style.background = 'transparent'}
                  >
                    <span>Sign Out</span>
                  </button>
                </div>
              )}
            </div>
          )}

          {currentPage !== 'profile' && (
            <button
              type="button"
              className="nav-hamburger-btn"
              onClick={() => {
                setMobileMenuOpen((prev) => !prev)
                setProfileDropdownOpen(false)
              }}
              aria-label={mobileMenuOpen ? 'Close navigation menu' : 'Open navigation menu'}
              aria-expanded={mobileMenuOpen}
            >
              {mobileMenuOpen ? (
                <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round">
                  <line x1="18" y1="6" x2="6" y2="18" />
                  <line x1="6" y1="6" x2="18" y2="18" />
                </svg>
              ) : (
                <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round">
                  <line x1="3" y1="6" x2="21" y2="6" />
                  <line x1="3" y1="12" x2="21" y2="12" />
                  <line x1="3" y1="18" x2="21" y2="18" />
                </svg>
              )}
            </button>
          )}
        </div>

        {mobileMenuOpen && currentPage !== 'profile' && (
          <nav className="mobile-nav-drawer" aria-label="Mobile Navigation">
            <button className={`mobile-nav-link ${currentPage === 'home' ? 'active' : ''}`} onClick={() => navigateTo('home')}>
              Home
            </button>
            <button className={`mobile-nav-link ${currentPage === 'authors' ? 'active' : ''}`} onClick={() => navigateTo('authors')}>
              Authors
            </button>
            <button className={`mobile-nav-link ${currentPage === 'articles' ? 'active' : ''}`} onClick={() => navigateTo('articles')}>
              Reading Room
            </button>
            <button className={`mobile-nav-link ${currentPage === 'community' ? 'active' : ''}`} onClick={() => navigateTo('community')}>
              Community
            </button>
            <button className={`mobile-nav-link ${currentPage === 'about' ? 'active' : ''}`} onClick={() => navigateTo('about')}>
              About ShelfKnows
            </button>
          </nav>
        )}
      </header>

      {/* ================= PAGE: HOME ================= */}
      {currentPage === 'home' && (
        <>
          {/* 2. Hero Section with Background Video Scoped Only to Hero Fold */}
          <section className="hero-section-outer">
            <div className="hero-video-wrapper" aria-hidden="true">
              <video
                className="hero-bg-video-element hero-video-desktop"
                src={homeVideo}
                autoPlay
                loop
                muted
                playsInline
              />
              <video
                className="hero-bg-video-element hero-video-mobile"
                src={homeMobileVideo}
                autoPlay
                loop
                muted
                playsInline
              />
              <div className="hero-video-gradient-overlay" />
            </div>

            <div className="hero-atelier-container">
              <div className="hero-left-content">
                <h1 className="hero-headline-serif">
                  Your Bookshelf <br />
                  Says More About You <br />
                  <em>Than You Think.</em>
                </h1>

                <p className="hero-subtext">
                  Meet <strong style={{ color: 'var(--forest-deep)', fontWeight: 800 }}>ShelfKnows</strong> — an AI-powered book recommendation platform built to help you discover your next favorite read through the moods you crave, the books you love, and the shelf you've built.
                </p>
              </div>
            </div>
          </section>

          {/* 4. Curated Recommendations Section */}
          <section className="section-wrapper" id="curated-results-shelf">
            {/* Search Box & Try Exploring Pills - Cleanly positioned above Curator Controls Bar */}
            <div className="curator-search-block">
              <div className="curator-search-header">
                <h2 className="curator-search-lead-serif">Not sure what to pick up next?</h2>
                <p className="curator-search-lead-sub">
                  Just type what's on your mind in the search bar below — a mood, a feeling, or the kind of story you want to read — and let ShelfKnows help you find your next book.
                </p>
              </div>

              <div className="search-box-atelier">
                <input
                  type="text"
                  className="search-input-atelier"
                  placeholder="e.g. feeling low, a cozy read, or Atomic Habits"
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  onKeyDown={(e) => e.key === 'Enter' && handleSearch()}
                />
                <button
                  className="btn-search-atelier"
                  onClick={() => handleSearch()}
                  disabled={loading || !query.trim() || (books.length > 0 && query.trim() === lastSearchedQuery && Number(topK) === lastSearchedTopK)}
                >
                  {loading ? 'Curating...' : 'Discover Books'}
                </button>
              </div>

              {/* Results Count Control (Just below Search Bar, above Try Exploring) */}
              <div
                className="curator-count-row"
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  flexWrap: 'wrap',
                  gap: '0.6rem',
                  margin: '0.55rem auto 2rem auto',
                  fontSize: '0.88rem'
                }}
              >
                <span style={{ color: 'var(--text-muted)', fontWeight: 400 }}>Select how many books you want ShelfKnows to recommend:</span>
                <select
                  className="curator-select-dropdown"
                  value={topK}
                  onChange={(e) => {
                    const nextTopK = Number(e.target.value)
                    setTopK(nextTopK)
                    if (books.length > 0 && lastSearchedQuery) {
                      handleSearch(lastSearchedQuery, nextTopK)
                    }
                  }}
                >
                  <option value={3}>Top 3</option>
                  <option value={5}>Top 5</option>
                  <option value={8}>Top 8</option>
                  <option value={10}>Top 10</option>
                </select>
              </div>

              {/* Prompt Inspiration Pills */}
              <div className="prompt-chips-group">
                <span
                  className="chip-label-subtle"
                  style={{
                    fontFamily: 'var(--font-heading)',
                    fontVariationSettings: "'SOFT' 100, 'WONK' 0",
                    fontStyle: 'italic',
                    fontWeight: 700,
                    fontSize: '1.15rem',
                    color: 'var(--forest-deep)',
                    letterSpacing: '-0.015em'
                  }}
                >
                  No fancy words needed, you can search something as simple as:
                </span>
                {samplePrompts.map((sample, idx) => (
                  <button
                    key={idx}
                    className="inspiration-chip-btn"
                    onClick={() => onChipClick(sample)}
                  >
                    {sample}
                  </button>
                ))}
              </div>
            </div>

            {/* Results Header & Grid (Appears when search is initiated or results exist) */}
            {(books.length > 0 || loading || error || query) && (
              <>
                <div className="section-editorial-header" style={{ marginTop: '3.2rem' }}>
                  <h2 className="section-title-serif">
                    {query ? (() => {
                      const rawName = profile?.full_name || user?.user_metadata?.full_name || ''
                      const firstName = rawName.trim().split(/\s+/)[0] || 'there'
                      const count = books.length > 0 ? books.length : Number(topK)
                      return (
                        <>
                          <span>
                            Hey {firstName}, here are my top {count} book {count === 1 ? 'recommendation' : 'recommendations'} for
                          </span>{' '}
                          <span className="title-query-cream">"{query}"</span>
                        </>
                      )
                    })() : (
                      <>
                        <span className="title-prefix-italic">Handpicked</span>{' '}
                        <span className="title-query-cream">Literary Gems</span>
                      </>
                    )}
                  </h2>
                  {!loading && books.length > 0 && (
                    <p className="clickable-title-hint">
                      Curious what a book is actually about before reading? Tap any book title to see its synopsis, details about the incredible authors &amp; more.
                    </p>
                  )}
                </div>

                {loading && (
                  <div style={{ textAlign: 'center', padding: '4rem 1rem', color: 'var(--text-muted)' }}>
                    <div style={{
                      width: '42px',
                      height: '42px',
                      border: '3px solid var(--border-warm)',
                      borderTopColor: 'var(--forest-deep)',
                      borderRadius: '50%',
                      animation: 'spin 0.8s linear infinite',
                      margin: '0 auto 1.2rem auto'
                    }}></div>
                    <p style={{ fontFamily: 'var(--font-heading)', fontStyle: 'italic', fontSize: '1.1rem' }}>
                      Understanding your prompt and matching themes across 15,000+ books...
                    </p>
                  </div>
                )}

                {error && (
                  <div style={{ background: '#FEF2F2', border: '1px solid #FCA5A5', padding: '2rem', borderRadius: '16px', textAlign: 'center', color: '#B91C1C' }}>
                    <p>{error}</p>
                  </div>
                )}

                {!loading && !error && query && books.length === 0 && (
                  <div style={{ textAlign: 'center', padding: '3.5rem 1.5rem', color: 'var(--text-muted)' }}>
                    <p style={{ fontFamily: 'var(--font-heading)', fontSize: '1.3rem', color: 'var(--forest-deep)', marginBottom: '0.4rem' }}>
                      No matching books found for "{query}"
                    </p>
                    <p style={{ fontSize: '0.9rem' }}>
                      Try exploring with a broader theme or another prompt pill above.
                    </p>
                  </div>
                )}

                {!loading && !error && books.length > 0 && (
                  <div className="books-editorial-grid">
                    {books.map((book, idx) => renderEditorialBookCard(book, idx, 'rec'))}
                  </div>
                )}
              </>
            )}

            {/* Literary Thought Carousel (Permanently visible below recommended books or toggle bar) */}
            {!loading && (
              <div className="literary-quote-atelier" style={{ marginTop: '3.2rem' }}>
                <div className="quote-badge-pill">
                  <span>Whispers from the Shelf</span>
                </div>

                <div className={`quote-content-wrapper ${quoteFading ? 'fading' : ''}`}>
                  <blockquote className="literary-quote-text">
                    “{literaryQuotes[activeQuoteIdx].quote}”
                  </blockquote>
                  <div className="literary-quote-author">
                    — {literaryQuotes[activeQuoteIdx].author.toUpperCase()}
                  </div>
                </div>

                {/* Subtle Carousel Controls & Minimal Navigation Dots */}
                <div className="quote-carousel-nav">
                  <button
                    className="quote-nav-btn"
                    onClick={handlePrevQuote}
                    title="Previous thought"
                    aria-label="Previous quote"
                  >
                    ‹
                  </button>

                  <div className="quote-dots-indicator">
                    {literaryQuotes.map((_, idx) => (
                      <button
                        key={idx}
                        className={`quote-dot ${idx === activeQuoteIdx ? 'active' : ''}`}
                        onClick={() => {
                          setQuoteFading(true)
                          setTimeout(() => {
                            setActiveQuoteIdx(idx)
                            setQuoteFading(false)
                          }, 280)
                        }}
                        aria-label={`Go to quote ${idx + 1}`}
                      />
                    ))}
                  </div>

                  <button
                    className="quote-nav-btn"
                    onClick={handleNextQuote}
                    title="Next thought"
                    aria-label="Next quote"
                  >
                    ›
                  </button>
                </div>
              </div>
            )}

          </section>

          {/* 4.5. Curated for You · Tailored to Your Shelf */}
          {savedBooks.length > 0 && (shelfTailoredLoading || shelfTailoredBooks.length > 0) && (
            <section className="bestsellers-strip-container" id="shelf-tailored-picks" style={{ paddingBottom: '1rem' }}>
              <div className="section-wrapper">
                <div className="section-editorial-header">
                  <h2 className="section-title-serif">Books Your Shelf Thinks You'll Love</h2>
                  <p style={{ color: 'var(--text-muted)', fontSize: '0.95rem', marginTop: '0.4rem' }}>
                    Based on the stories you've saved, here are 5 reads that quietly match your vibe — tap any book title for its synopsis, author details &amp; more.
                  </p>
                </div>

                {shelfTailoredLoading && shelfTailoredBooks.length === 0 ? (
                  <div style={{ textAlign: 'center', padding: '2.5rem 1rem', color: 'var(--text-muted)' }}>
                    <p style={{ fontFamily: 'var(--font-heading)', fontStyle: 'italic', fontSize: '1.05rem' }}>
                      Finding books tailored to Your Shelf...
                    </p>
                  </div>
                ) : (
                  <div className="books-editorial-grid">
                    {shelfTailoredBooks.map((book, idx) => renderEditorialBookCard(book, idx, 'shelf_tailored'))}
                  </div>
                )}
              </div>
            </section>
          )}

          {/* 5. Top Rated Recommended Books from Community */}
          <section className="bestsellers-strip-container" id="community-picks-shelf">
            <div className="section-wrapper">
              <div className="section-editorial-header">
                <h2 className="section-title-serif">Top Rated Books from the ShelfKnows Community</h2>
                <p style={{ color: 'var(--text-muted)', fontSize: '0.95rem', marginTop: '0.4rem' }}>
                  The top-rated stories recommended by your fellow readers.
                </p>
              </div>

              {mostLikedCommunityBooks.length === 0 ? (
                <div style={{ textAlign: 'center', padding: '3.5rem 1.5rem', background: 'var(--bg-surface)', borderRadius: '20px', border: '1px dashed var(--border-warm)' }}>
                  <p style={{ fontFamily: 'var(--font-heading)', fontSize: '1.25rem', color: 'var(--forest-deep)', marginBottom: '0.4rem' }}>
                    No community recommendations yet.
                  </p>
                  <p style={{ fontSize: '0.9rem', color: 'var(--text-muted)', marginBottom: '1.2rem' }}>
                    Be the first reader to recommend a book you love in The Community.
                  </p>
                  <button
                    className="btn-search-atelier"
                    style={{ padding: '0.65rem 1.8rem', fontSize: '0.88rem' }}
                    onClick={() => {
                      navigateTo('community')
                      setShowCommunityForm(true)
                    }}
                  >
                    Recommend a Book in The Community →
                  </button>
                </div>
              ) : (
                <div className="community-feed-container">
                  {mostLikedCommunityBooks.map((item, index) => {
                    const saved = isBookSaved(item)
                    return (
                      <article key={item.id || index} className="community-post-card">
                        {/* Author Header + Genre & Likes in Top-Right */}
                        <div className="community-author-row">
                          <div className="community-author-info">
                            <UserAvatar
                              src={getAuthorAvatar(item.author_name, item.avatar)}
                              name={item.author_name || 'Reader'}
                              size={44}
                              className="community-avatar-img"
                            />
                            <div>
                              <div style={{
                                fontSize: '0.68rem',
                                fontWeight: 800,
                                letterSpacing: '0.08em',
                                textTransform: 'uppercase',
                                color: 'var(--text-muted)',
                                marginBottom: '0.18rem',
                                lineHeight: 1
                              }}>
                                Recommended by
                              </div>
                              <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', flexWrap: 'wrap' }}>
                                <span style={{ fontWeight: 800, fontSize: '1rem', color: 'var(--text-dark)' }}>
                                  {item.author_name || 'Reader'}
                                </span>
                              </div>
                              <div style={{ fontSize: '0.78rem', color: 'var(--text-muted)', marginTop: '0.15rem' }}>
                                {item.author_role || 'Your Fellow Reader'}{item.date ? ` • ${item.date}` : ''}
                              </div>
                            </div>
                          </div>

                          <span className="community-genre-badge">
                            {item.genre || 'Other'}
                          </span>
                        </div>

                        {/* Highlighted Book & Info Showcase */}
                        <div className="community-book-box">
                          <CommunityBookCover
                            cover={item.book_cover}
                            title={item.book_title}
                            author={item.book_author}
                            genre={item.genre}
                          />
                          <div style={{ minWidth: 0 }}>
                            <h3 style={{
                              fontFamily: 'var(--font-heading)',
                              fontSize: '1.75rem',
                              lineHeight: 1.22,
                              color: 'var(--forest-deep)',
                              margin: '0 0 0.45rem 0',
                              letterSpacing: '-0.015em'
                            }}>
                              {item.book_title}
                            </h3>
                            <div style={{ fontSize: '0.98rem', color: 'var(--text-muted)', fontWeight: 400 }}>
                              by {item.book_author || 'Unknown Author'}
                            </div>
                          </div>
                        </div>

                        {/* A Few Words on This Read */}
                        {item.why_loved && (
                          <div style={{ marginTop: '1.4rem', marginBottom: '1.4rem', textAlign: 'center', padding: '0.2rem 0.5rem' }}>
                            <div style={{ display: 'flex', justifyContent: 'center', marginBottom: '0.85rem' }}>
                              <span className="quote-badge-pill" style={{ marginBottom: 0, padding: '0.35rem 0.95rem', fontSize: '0.68rem', letterSpacing: '0.12em' }}>
                                A Few Words on This Read
                              </span>
                            </div>
                            <p style={{
                              fontSize: '0.96rem',
                              lineHeight: 1.72,
                              color: 'var(--text-dark)',
                              margin: '0 auto',
                              maxWidth: '100%',
                              textAlign: 'center'
                            }}>
                              {item.why_loved}
                            </p>
                          </div>
                        )}

                        {/* Favorite Line / Quote */}
                        {item.favorite_quote && (
                          <div style={{ marginTop: '1.5rem', marginBottom: '1.6rem', textAlign: 'center', padding: '0.4rem 0.5rem' }}>
                            <div style={{ display: 'flex', justifyContent: 'center', marginBottom: '1rem' }}>
                              <span className="quote-badge-pill" style={{ marginBottom: 0, padding: '0.35rem 0.95rem', fontSize: '0.68rem', letterSpacing: '0.12em' }}>
                                Favorite Line / Quote
                              </span>
                            </div>
                            <p
                              className="literary-quote-text"
                              style={{
                                fontSize: '1.22rem',
                                lineHeight: 1.68,
                                margin: '0 auto',
                                maxWidth: '100%',
                                textAlign: 'center'
                              }}
                            >
                              “{item.favorite_quote.replace(/^[“"']+|[”"']+$/g, '')}”
                            </p>
                          </div>
                        )}

                        {/* Bottom Action Bar: Thoughts + Save to My Shelf + Discover More Like This */}
                        <div className="community-actions-bar" style={{ justifyContent: 'center', gap: '0.8rem', flexWrap: 'wrap' }}>
                          <button
                            type="button"
                            className="community-action-btn"
                            onClick={() => handleToggleComments(item.id)}
                          >
                            <span>💬</span>
                            <span>{item.comments?.length || 0} {item.comments?.length === 1 ? 'Thought' : 'Thoughts'}</span>
                          </button>

                          <button
                            type="button"
                            className={`btn-card-action btn-save-shelf ${saved ? 'saved' : ''}`}
                            onClick={(e) => {
                              e.stopPropagation()
                              toggleSaveBook({
                                title: item.book_title,
                                authors: item.book_author || 'Unknown Author',
                                image_url: item.book_cover || '',
                                description: item.why_loved || '',
                                genre: item.genre || ''
                              }, e)
                            }}
                          >
                            <span>{saved ? '★' : '☆'}</span>
                            <span>{saved ? 'Saved to Your Shelf' : 'Save to My Shelf'}</span>
                          </button>

                          <button
                            type="button"
                            className="btn-card-action btn-discover-more"
                            onClick={(e) => {
                              e.stopPropagation()
                              const nextQ = `books like ${item.book_title}`
                              setQuery(nextQ)
                              handleSearch(nextQ)
                            }}
                          >
                            Discover More Like This
                          </button>
                        </div>

                        <BookCardFooter
                          book={{ title: item.book_title, authors: item.book_author }}
                          userRating={userBookRatings[getBookKey({ title: item.book_title })] || 0}
                          onRate={handleRateBook}
                        />

                        {renderThoughtsThread(item, 'home-comment-input')}
                      </article>
                    )
                  })}
                </div>
              )}
            </div>
          </section>
        </>
      )}

      {/* ================= PAGE: BOOK DETAIL VIEW ================= */}
      {currentPage === 'book-detail' && detailBook && (() => {
        const saved = isBookSaved(detailBook)
        const links = getBookExternalLinks(detailBook.title, detailBook.authors)
        const ratingNum = detailBook.average_rating ? Number(detailBook.average_rating) : 4.0
        const filledStars = Math.round(ratingNum)
        const userRating = userBookRatings[getBookKey(detailBook)] || 0
        const genreList = detailBook.genres
          ? String(detailBook.genres).split(',').map((g) => g.trim()).filter(Boolean)
          : []
        const synopsisText = detailBook.description || 'Detailed synopsis available in the catalog edition.'
        const isSynopsisExpanded = expandedBoxes['detail_page_synopsis']

        return (
          <main className="book-detail-page-shell">
            <div className="book-detail-page-inner">
              <button
                type="button"
                className="book-detail-back-btn"
                onClick={closeBookDetailPage}
              >
                ← Back
              </button>

              <div className="book-detail-layout">
                {/* Left Column: Cover + Primary Actions + Rate This Book */}
                <aside className="book-detail-left-col">
                  <div className="book-detail-cover-frame">
                    {detailBook.image_url ? (
                      <img
                        src={detailBook.image_url}
                        alt={detailBook.title}
                        className="book-detail-cover-img"
                        onError={(e) => {
                          e.target.style.display = 'none';
                          e.target.nextSibling.style.display = 'flex';
                        }}
                      />
                    ) : null}
                    <div
                      className="book-detail-cover-fallback"
                      style={{ display: detailBook.image_url ? 'none' : 'flex' }}
                    >
                      {detailBook.title}
                    </div>
                  </div>

                  <div className="book-detail-rate-box">
                    <div className="book-detail-rate-stars">
                      {[1, 2, 3, 4, 5].map((star) => (
                        <button
                          key={star}
                          type="button"
                          className={`book-rate-star-btn ${star <= userRating ? 'filled' : ''}`}
                          style={{ fontSize: '1.35rem' }}
                          onClick={() => handleRateBook(detailBook, star)}
                          title={`Rate ${star} out of 5`}
                          aria-label={`Rate ${star} out of 5`}
                        >
                          {star <= userRating ? '★' : '☆'}
                        </button>
                      ))}
                    </div>
                    <span className="book-detail-rate-label">
                      {userRating ? `Your rating: ${userRating}/5` : 'Rate this book'}
                    </span>
                  </div>

                  <div className="book-external-links-row" style={{ justifyContent: 'center', marginTop: '0.35rem' }}>
                    <span className="book-external-label">Get this book:</span>
                    <a href={links.amazon} target="_blank" rel="noopener noreferrer" className="book-ext-link">
                      Amazon ↗
                    </a>
                  </div>
                </aside>

                {/* Right Column: Title, Author, Ratings, Synopsis, Why Picked, Genres, Published Year */}
                <section className="book-detail-right-col">
                  <h1 className="book-detail-title">{detailBook.title}</h1>
                  <div className="book-detail-author">
                    By {detailBook.authors || 'Unknown Author'}
                  </div>

                  <div className="book-detail-rating-row">
                    <div className="book-detail-stars-visual" aria-label={`Rated ${ratingNum.toFixed(2)} out of 5`}>
                      {[1, 2, 3, 4, 5].map((idx) => (
                        <span
                          key={idx}
                          className={idx <= filledStars ? 'book-detail-star-filled' : 'book-detail-star-empty'}
                        >
                          ★
                        </span>
                      ))}
                    </div>
                    <span className="book-detail-rating-score">{ratingNum.toFixed(2)}</span>
                    {detailBook.ratings_count ? (
                      <span className="book-detail-rating-count">
                        ({Number(detailBook.ratings_count).toLocaleString()} ratings)
                      </span>
                    ) : null}
                  </div>

                  {formatBookMetaLine(detailBook) && (
                    <div className="book-detail-published">
                      {formatBookMetaLine(detailBook)}
                    </div>
                  )}

                  {genreList.length > 0 && (
                    <div className="book-detail-genres-wrap">
                      <span className="book-detail-genres-label">Genres</span>
                      <div className="book-detail-genres-list">
                        {genreList.map((g, gIdx) => (
                          <span key={gIdx} className="book-detail-genre-tag">
                            {g}
                          </span>
                        ))}
                      </div>
                    </div>
                  )}

                  <div className="book-detail-section-block">
                    <h2 className="book-detail-section-heading">Book Synopsis</h2>
                    <p className={`book-detail-synopsis-text ${isSynopsisExpanded ? 'expanded' : ''}`}>
                      {synopsisText}
                    </p>
                    {synopsisText.length > 360 && (
                      <button
                        type="button"
                        className="btn-read-more-toggle"
                        style={{ marginTop: '0.45rem' }}
                        onClick={() => toggleBoxExpand('detail_page_synopsis')}
                      >
                        {isSynopsisExpanded ? 'Show Less ▴' : 'Show more ▾'}
                      </button>
                    )}
                  </div>

                  {detailReturnPage !== 'authors' && (() => {
                    const primaryAuthor = String(detailBook.authors || '').split(',')[0].trim()
                    if (!primaryAuthor || primaryAuthor.toLowerCase() === 'unknown author') return null
                    return (
                      <div className="book-detail-section-block book-detail-author-bio-section">
                        <h2 className="book-detail-section-heading">About the Author</h2>
                        <div className="book-detail-author-card">
                          <div className="author-avatar-badge" style={{ flexShrink: 0 }}>
                            {detailAuthorMeta?.photo_url ? (
                              <img
                                src={detailAuthorMeta.photo_url}
                                alt={primaryAuthor}
                                className="author-avatar-img"
                                onError={(e) => {
                                  e.target.style.display = 'none';
                                  if (e.target.nextSibling) e.target.nextSibling.style.display = 'flex';
                                }}
                              />
                            ) : null}
                            <span style={{ display: detailAuthorMeta?.photo_url ? 'none' : 'flex', alignItems: 'center', justifyContent: 'center', width: '100%', height: '100%' }}>
                              {getAuthorInitials(primaryAuthor)}
                            </span>
                          </div>
                          <div className="book-detail-author-bio-body">
                            <div className="author-info-name">{primaryAuthor}</div>
                            {detailAuthorMeta?.book_count ? (
                              <div className="author-books-count-row" style={{ marginTop: '0.3rem' }}>
                                {detailAuthorMeta.book_count} {detailAuthorMeta.book_count === 1 ? 'book' : 'books'} in ShelfKnows
                              </div>
                            ) : null}
                            {(detailAuthorMeta?.total_ratings > 0 || detailAuthorMeta?.avg_rating > 0) && (
                              <div className="author-card-stats-row">
                                {detailAuthorMeta.total_ratings > 0 && (
                                  <span>{Number(detailAuthorMeta.total_ratings).toLocaleString()} ratings</span>
                                )}
                                {detailAuthorMeta.total_ratings > 0 && detailAuthorMeta.avg_rating > 0 && (
                                  <span className="author-stats-sep">|</span>
                                )}
                                {detailAuthorMeta.avg_rating > 0 && (
                                  <span>avg rating: {Number(detailAuthorMeta.avg_rating).toFixed(2)}</span>
                                )}
                              </div>
                            )}
                            {(() => {
                              const dAuthorGenres = Array.isArray(detailAuthorMeta?.top_genres) && detailAuthorMeta.top_genres.length > 0
                                ? detailAuthorMeta.top_genres.slice(0, 4)
                                : String(detailAuthorMeta?.genre || '')
                                    .split(',')
                                    .map((g) => g.trim())
                                    .filter(Boolean)
                                    .slice(0, 4)
                              if (dAuthorGenres.length === 0) return null
                              return (
                                <div className="author-card-genres-wrap">
                                  <span className="author-card-genres-label">Genres</span>
                                  <div className="author-card-genres-list">
                                    {dAuthorGenres.map((g, gIdx) => (
                                      <span key={gIdx} className="author-card-genre-tag">
                                        {g}
                                      </span>
                                    ))}
                                  </div>
                                </div>
                              )
                            })()}
                            {detailAuthorMeta?.bio ? (
                              <p className="book-detail-author-bio-text">{detailAuthorMeta.bio}</p>
                            ) : null}
                            <button
                              type="button"
                              className="book-detail-author-link-btn"
                              style={{ marginTop: '0.5rem' }}
                              onClick={() => {
                                setDetailBook(null)
                                navigateTo('authors')
                                handleSelectAuthor(primaryAuthor)
                              }}
                            >
                              Explore books by {primaryAuthor} on ShelfKnows →
                            </button>
                          </div>
                        </div>
                      </div>
                    )
                  })()}

                  <div className="card-actions-row" style={{ marginTop: '1.6rem' }}>
                    <ShelfSaveButton
                      book={detailBook}
                      saved={saved}
                      onToggle={toggleSaveBook}
                    />

                    <button
                      type="button"
                      className="btn-card-action btn-discover-more"
                      onClick={() => {
                        const nextQ = `books like ${detailBook.title}`
                        setQuery(nextQ)
                        setDetailBook(null)
                        navigateTo('home')
                        handleSearch(nextQ)
                      }}
                    >
                      Discover More Like This
                    </button>
                  </div>
                </section>
              </div>
            </div>
          </main>
        )
      })()}

      {/* ================= PAGE: AUTHORS DIRECTORY & BOOKS ================= */}
      {currentPage === 'authors' && (
        <main className="editorial-page-container">
          {!selectedAuthor ? (
            <>
              <div className="editorial-page-hero">
                <h1 className="editorial-page-title">Meet the Authors</h1>
                <p className="editorial-page-subtitle">
                  From familiar favorites to new voices — explore the authors behind the stories you love.
                </p>
              </div>

              {/* Author Search Bar */}
              <div className="author-search-bar" style={{ maxWidth: '720px', margin: '0 auto 0.65rem auto' }}>
                <span className="author-search-icon">🔍</span>
                <input
                  type="text"
                  className="author-search-input"
                  placeholder="Search by author name (e.g. Stephen King, Jane Austen)..."
                  value={authorSearchQuery}
                  onChange={(e) => setAuthorSearchQuery(e.target.value)}
                />
                {authorSearchQuery && (
                  <button
                    className="author-search-clear"
                    onClick={() => setAuthorSearchQuery('')}
                    title="Clear search"
                  >
                    ✕
                  </button>
                )}
              </div>

              <p style={{ textAlign: 'center', fontSize: '0.88rem', color: 'var(--text-muted)', margin: '0 auto 1.65rem auto' }}>
                Don't see your favorite author below? Just search above to explore thousands more authors.
              </p>

              {/* Authors Grid */}
              {loadingAuthors ? (
                <div style={{ textAlign: 'center', padding: '5rem 1rem' }}>
                  <div className="atelier-spinner" style={{ margin: '0 auto 1.2rem auto' }}></div>
                  <p style={{ color: 'var(--text-muted)', fontSize: '0.95rem' }}>Searching authors...</p>
                </div>
              ) : !backendOnline ? (
                <div style={{ textAlign: 'center', padding: '4rem 1.5rem', background: 'var(--bg-surface)', borderRadius: '20px', border: '1px dashed var(--border-warm)', maxWidth: '680px', margin: '0 auto' }}>
                  <div style={{ fontSize: '2.2rem', marginBottom: '0.6rem' }}>🔌</div>
                  <p style={{ fontFamily: 'var(--font-heading)', fontSize: '1.35rem', color: 'var(--forest-deep)', marginBottom: '0.4rem' }}>
                    Backend Server is Offline
                  </p>
                  <p style={{ fontSize: '0.92rem', color: 'var(--text-muted)', maxWidth: '500px', margin: '0 auto 1.4rem auto', lineHeight: 1.6 }}>
                    The 7,500+ authors catalog and 15,000+ book dataset are loaded by the FastAPI backend. Please start the backend server in your terminal.
                  </p>
                  <button
                    className="btn-search-atelier"
                    style={{ padding: '0.6rem 1.5rem', fontSize: '0.86rem' }}
                    onClick={() => {
                      checkHealth()
                      fetchPopularAuthors()
                    }}
                  >
                    🔄 Retry Connection
                  </button>
                </div>
              ) : popularAuthors.length === 0 ? (
                <div style={{ textAlign: 'center', padding: '4rem 1rem', background: 'var(--bg-surface)', borderRadius: '20px', border: '1px dashed var(--border-warm)' }}>
                  <p style={{ fontFamily: 'var(--font-heading)', fontSize: '1.3rem', color: 'var(--forest-deep)', marginBottom: '0.4rem' }}>
                    No authors found matching "{authorSearchQuery}"
                  </p>
                  <p style={{ fontSize: '0.9rem', color: 'var(--text-muted)' }}>
                    Try searching with a shorter name or common spelling.
                  </p>
                </div>
              ) : (
                <div id="authors-catalog-anchor">
                  {authorSearchQuery.trim() ? (
                    <div style={{ textAlign: 'center', marginBottom: '1.4rem', fontSize: '0.88rem', color: 'var(--forest-deep)', fontWeight: 600 }}>
                      Found <strong>{popularAuthors.length}</strong> {popularAuthors.length === 1 ? 'author' : 'authors'} for "{authorSearchQuery}"
                    </div>
                  ) : null}
                  <div className="author-directory-grid">
                    {popularAuthors
                      .slice((authorsCatalogCurrentPage - 1) * AUTHORS_PER_PAGE, authorsCatalogCurrentPage * AUTHORS_PER_PAGE)
                      .map((author, i) => (
                        <div
                          key={i}
                          className="author-directory-card"
                          onClick={() => handleSelectAuthor(author.name)}
                          title={`Click to view all books by ${author.name}`}
                        >
                          <div className="author-avatar-badge">
                            {author.photo_url ? (
                              <img
                                src={author.photo_url}
                                alt={author.name}
                                className="author-avatar-img"
                                onError={(e) => {
                                  e.target.style.display = 'none';
                                  if (e.target.nextSibling) e.target.nextSibling.style.display = 'flex';
                                }}
                              />
                            ) : null}
                            <span style={{ display: author.photo_url ? 'none' : 'flex', alignItems: 'center', justifyContent: 'center', width: '100%', height: '100%' }}>
                              {getAuthorInitials(author.name)}
                            </span>
                          </div>
                          <div className="author-info-content">
                            <div className="author-info-name">{author.name}</div>
                            <div className="author-books-count-row">
                              {author.book_count} {author.book_count === 1 ? 'book' : 'books'} in ShelfKnows
                            </div>
                            {(author.total_ratings > 0 || author.avg_rating > 0) && (
                              <div className="author-card-stats-row">
                                {author.total_ratings > 0 && (
                                  <span>{Number(author.total_ratings).toLocaleString()} ratings</span>
                                )}
                                {author.total_ratings > 0 && author.avg_rating > 0 && (
                                  <span className="author-stats-sep">|</span>
                                )}
                                {author.avg_rating > 0 && (
                                  <span>avg rating: {Number(author.avg_rating).toFixed(2)}</span>
                                )}
                              </div>
                            )}
                            {(() => {
                              const cardGenres = Array.isArray(author.top_genres) && author.top_genres.length > 0
                                ? author.top_genres.slice(0, 4)
                                : String(author.genre || '')
                                    .split(',')
                                    .map((g) => g.trim())
                                    .filter(Boolean)
                                    .slice(0, 4)
                              if (cardGenres.length === 0) return null
                              return (
                                <div className="author-card-genres-wrap">
                                  <span className="author-card-genres-label">Genres</span>
                                  <div className="author-card-genres-list">
                                    {cardGenres.map((g, gIdx) => (
                                      <span key={gIdx} className="author-card-genre-tag">
                                        {g}
                                      </span>
                                    ))}
                                  </div>
                                </div>
                              )
                            })()}
                          </div>
                          <span style={{ color: 'var(--forest-deep)', fontWeight: 'bold', fontSize: '1.05rem', marginLeft: 'auto', paddingLeft: '0.4rem', flexShrink: 0 }}>→</span>
                        </div>
                      ))}
                  </div>

                  {/* Pagination Bar for Authors Directory (8 authors per page) */}
                  {Math.ceil(popularAuthors.length / AUTHORS_PER_PAGE) > 1 && (
                    <div className="genre-pagination-bar author-pagination-bar">
                      <div className="genre-pagination-info">
                        Page <strong>{authorsCatalogCurrentPage}</strong> of <strong>{Math.ceil(popularAuthors.length / AUTHORS_PER_PAGE)}</strong>
                      </div>

                      <div className="genre-pagination-controls">
                        <button
                          className="pagination-nav-btn"
                          disabled={authorsCatalogCurrentPage === 1}
                          onClick={() => {
                            const prevP = authorsCatalogCurrentPage - 1
                            setAuthorsCatalogCurrentPage(prevP)
                          }}
                        >
                          PREV
                        </button>

                        {getAuthorsCatalogPageNumbers().map((p, idx) => {
                          if (p === '...') {
                            return (
                              <span key={`authors-ellipsis-${idx}`} className="pagination-ellipsis">
                                …
                              </span>
                            )
                          }
                          return (
                            <button
                              key={p}
                              className={`pagination-page-btn ${authorsCatalogCurrentPage === p ? 'active' : ''}`}
                              onClick={() => {
                                setAuthorsCatalogCurrentPage(p)
                              }}
                            >
                              {p}
                            </button>
                          )
                        })}

                        <button
                          className="pagination-nav-btn"
                          disabled={authorsCatalogCurrentPage === Math.ceil(popularAuthors.length / AUTHORS_PER_PAGE)}
                          onClick={() => {
                            const nextP = authorsCatalogCurrentPage + 1
                            setAuthorsCatalogCurrentPage(nextP)
                          }}
                        >
                          NEXT
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              )}
            </>
          ) : (
            <>
              {/* Back Button */}
              <button
                className="btn-back-authors"
                onClick={() => {
                  setSelectedAuthor(null)
                  setAuthorCurrentPage(1)
                }}
              >
                ← Back to All Authors
              </button>

              {/* Author Profile Header: Photo + Name + Total Books Pill + Ratings/Avg + Genres + About the Author */}
              {(() => {
                const totalBooksCount = authorTotalAvailable || selectedAuthorMeta?.book_count || authorBooks.length
                let authorGenres = Array.isArray(authorProfileStats?.top_genres) && authorProfileStats.top_genres.length > 0
                  ? authorProfileStats.top_genres.slice(0, 4)
                  : []
                if (authorGenres.length === 0) {
                  const genreCounts = {}
                  authorBooks.forEach((b) => {
                    String(b.genres || '')
                      .split(',')
                      .map((g) => g.trim())
                      .filter(Boolean)
                      .forEach((g) => {
                        genreCounts[g] = (genreCounts[g] || 0) + 1
                      })
                  })
                  authorGenres = Object.entries(genreCounts)
                    .sort((a, b) => b[1] - a[1])
                    .map(([g]) => g)
                    .slice(0, 4)
                }
                if (authorGenres.length === 0 && selectedAuthorMeta?.genre) {
                  authorGenres = String(selectedAuthorMeta.genre)
                    .split(',')
                    .map((g) => g.trim())
                    .filter(Boolean)
                    .slice(0, 4)
                }

                let totalRatings = authorProfileStats?.total_ratings ?? selectedAuthorMeta?.total_ratings ?? null
                let avgRating = authorProfileStats?.avg_rating ?? selectedAuthorMeta?.avg_rating ?? null
                if ((totalRatings === null || avgRating === null) && authorBooks.length > 0) {
                  let sumRc = 0
                  let weightedSum = 0
                  let simpleSum = 0
                  let validArCount = 0
                  authorBooks.forEach((b) => {
                    const rc = Number(b.ratings_count) || 0
                    const ar = Number(b.average_rating)
                    sumRc += rc
                    if (!Number.isNaN(ar) && ar > 0) {
                      weightedSum += ar * rc
                      simpleSum += ar
                      validArCount += 1
                    }
                  })
                  if (totalRatings === null) totalRatings = sumRc
                  if (avgRating === null && validArCount > 0) {
                    avgRating = sumRc > 0 ? weightedSum / sumRc : simpleSum / validArCount
                  }
                }

                return (
                  <div className="author-profile-banner">
                    <div className="author-profile-top">
                      <div className="author-avatar-badge author-profile-avatar">
                        {selectedAuthorMeta?.photo_url ? (
                          <img
                            src={selectedAuthorMeta.photo_url}
                            alt={selectedAuthor}
                            className="author-avatar-img"
                            onError={(e) => {
                              e.target.style.display = 'none';
                              if (e.target.nextSibling) e.target.nextSibling.style.display = 'flex';
                            }}
                          />
                        ) : null}
                        <span style={{ display: selectedAuthorMeta?.photo_url ? 'none' : 'flex', alignItems: 'center', justifyContent: 'center', width: '100%', height: '100%' }}>
                          {getAuthorInitials(selectedAuthor)}
                        </span>
                      </div>
                      <div className="author-profile-identity">
                        <h1 className="author-profile-name">{selectedAuthor}</h1>
                        {totalBooksCount > 0 && (
                          <div className="author-profile-books-wrap">
                            <span className="author-books-count-row">
                              {totalBooksCount} {totalBooksCount === 1 ? 'book' : 'books'} in ShelfKnows
                            </span>
                          </div>
                        )}
                        {(totalRatings > 0 || avgRating > 0) && (
                          <div className="author-profile-stats-row">
                            {totalRatings > 0 && (
                              <span>{Number(totalRatings).toLocaleString()} ratings</span>
                            )}
                            {totalRatings > 0 && avgRating > 0 && (
                              <span className="author-stats-sep">|</span>
                            )}
                            {avgRating > 0 && (
                              <span>avg rating: {Number(avgRating).toFixed(2)}</span>
                            )}
                          </div>
                        )}
                        {authorGenres.length > 0 && (
                          <div className="author-profile-genres-wrap">
                            <span className="book-detail-genres-label">Genres</span>
                            <div className="book-detail-genres-list">
                              {authorGenres.map((g, gIdx) => (
                                <span key={gIdx} className="book-detail-genre-tag">
                                  {g}
                                </span>
                              ))}
                            </div>
                          </div>
                        )}
                      </div>
                    </div>

                    {selectedAuthorMeta?.bio && (
                      <div className="author-profile-about-wrap">
                        <div className="author-profile-about-heading">About the Author</div>
                        <p className="author-profile-bio">{selectedAuthorMeta.bio}</p>
                      </div>
                    )}
                  </div>
                )
              })()}

              {/* Author Details Header */}
              <div className="author-selected-header" style={{ marginTop: '1.25rem' }}>
                <div>
                  <h2 style={{ fontFamily: 'var(--font-heading)', fontSize: '2.4rem', color: 'var(--forest-deep)', margin: 0 }}>
                    {`The ${selectedAuthor} Collection`}
                  </h2>
                  <p style={{ color: 'var(--text-muted)', fontSize: '0.95rem', marginTop: '0.35rem' }}>
                    Explore celebrated books, reader favorites, and hidden gems curated for your shelf — tap any book title for its synopsis &amp; more.
                  </p>
                </div>
              </div>

              {/* Author Books List in identical horizontal card format */}
              {loadingAuthorBooks ? (
                <div style={{ textAlign: 'center', padding: '5rem 1rem' }}>
                  <div className="atelier-spinner" style={{ margin: '0 auto 1.2rem auto' }}></div>
                  <p style={{ fontFamily: 'var(--font-heading)', fontStyle: 'italic', fontSize: '1.2rem', color: 'var(--forest-deep)' }}>
                    Retrieving all cataloged works by {selectedAuthor}...
                  </p>
                </div>
              ) : authorBooks.length === 0 ? (
                <div style={{ textAlign: 'center', padding: '4rem 1rem', background: 'var(--bg-surface)', borderRadius: '20px', border: '1px dashed var(--border-warm)' }}>
                  <p style={{ fontFamily: 'var(--font-heading)', fontSize: '1.3rem', color: 'var(--forest-deep)' }}>
                    No books found for this author in the current catalog.
                  </p>
                </div>
              ) : (
                <div id="author-books-anchor" className="author-books-container">
                  <div className="books-editorial-grid">
                    {authorBooks
                      .slice((authorCurrentPage - 1) * AUTHOR_BOOKS_PER_PAGE, authorCurrentPage * AUTHOR_BOOKS_PER_PAGE)
                      .map((book, idx) => renderEditorialBookCard(book, idx, 'author', 'authors'))}
                  </div>

                  {/* E-Commerce Pagination Bar for Author Books (5 books per page) */}
                  {Math.ceil(authorBooks.length / AUTHOR_BOOKS_PER_PAGE) > 1 && (
                    <div className="genre-pagination-bar author-pagination-bar">
                      <div className="genre-pagination-info">
                        Page <strong>{authorCurrentPage}</strong> of <strong>{Math.ceil(authorBooks.length / AUTHOR_BOOKS_PER_PAGE)}</strong>
                      </div>

                      <div className="genre-pagination-controls">
                        <button
                          className="pagination-nav-btn"
                          disabled={authorCurrentPage === 1}
                          onClick={() => {
                            const prevP = authorCurrentPage - 1
                            setAuthorCurrentPage(prevP)
                            document.getElementById('author-books-anchor')?.scrollIntoView({ behavior: 'smooth' })
                          }}
                        >
                          PREV
                        </button>

                        {getAuthorPageNumbers().map((p, idx) => {
                          if (p === '...') {
                            return (
                              <span key={`ellipsis-${idx}`} className="pagination-ellipsis">
                                …
                              </span>
                            )
                          }
                          return (
                            <button
                              key={p}
                              className={`pagination-page-btn ${authorCurrentPage === p ? 'active' : ''}`}
                              onClick={() => {
                                setAuthorCurrentPage(p)
                                document.getElementById('author-books-anchor')?.scrollIntoView({ behavior: 'smooth' })
                              }}
                            >
                              {p}
                            </button>
                          )
                        })}

                        <button
                          className="pagination-nav-btn"
                          disabled={authorCurrentPage === Math.ceil(authorBooks.length / AUTHOR_BOOKS_PER_PAGE)}
                          onClick={() => {
                            const nextP = authorCurrentPage + 1
                            setAuthorCurrentPage(nextP)
                            document.getElementById('author-books-anchor')?.scrollIntoView({ behavior: 'smooth' })
                          }}
                        >
                          NEXT
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              )}
            </>
          )}
        </main>
      )}

      {/* ================= PAGE: ARTICLES ================= */}
      {currentPage === 'articles' && (
        <main className="editorial-page-container">
          {!selectedArticle ? (
            <>
              <div className="editorial-page-hero">
                <h1 className="editorial-page-title">The Reading Room</h1>
                <p className="editorial-page-subtitle">
                  If you write about your reading experiences and how books have shaped your life, your perspective, or the way you see the world — we would love to read your words here too.
                </p>
                <div style={{ marginTop: '1.8rem', display: 'flex', justifyContent: 'center' }}>
                  <button
                    className="btn-search-atelier"
                    onClick={() => {
                      if (!requireAuthPrompt('Please sign in or create an account to share an article.')) return
                      setShowShareEssayForm(!showShareEssayForm)
                      if (!essayAuthor) {
                        setEssayAuthor(profile?.full_name || user?.user_metadata?.full_name || 'Reader')
                      }
                    }}
                    style={{ padding: '0.8rem 2.4rem', fontSize: '0.94rem', fontWeight: 700 }}
                  >
                    {showShareEssayForm ? '✕ Close Form' : 'Share it with your fellow readers →'}
                  </button>
                </div>
              </div>

              {/* Expandable Form: Share an Essay with Reading Room */}
              {showShareEssayForm && (
                <div className="recommend-card-box essay-share-card-box" style={{ maxWidth: '880px', marginBottom: '3.5rem', animation: 'fadeIn 0.3s ease' }}>
                  <div style={{ marginBottom: '1.4rem', borderBottom: '1px solid var(--border-warm)', paddingBottom: '0.9rem' }}>
                    <h3 style={{ fontFamily: 'var(--font-heading)', fontSize: '1.45rem', color: 'var(--forest-deep)', margin: 0 }}>
                      Share What You've Written — We'd Love to Read It ❤️
                    </h3>
                  </div>

                  <form onSubmit={handlePublishReadingRoomEssay}>
                    {/* 1. Literary Category / Shelf */}
                    <div style={{ marginBottom: '1.3rem' }}>
                      <label style={{ display: 'flex', alignItems: 'center', gap: '0.35rem', fontSize: '0.8rem', fontWeight: 800, textTransform: 'uppercase', letterSpacing: '0.06em', color: 'var(--forest-deep)', marginBottom: '0.55rem' }}>
                        <span>Category</span> <span style={{ color: '#E11D48' }}>*</span>
                      </label>
                      <select
                        required
                        value={essayCategory}
                        onChange={(e) => setEssayCategory(e.target.value)}
                        style={{
                          width: '100%',
                          padding: '0.75rem 2.5rem 0.75rem 1rem',
                          borderRadius: '12px',
                          border: '1.5px solid var(--border-warm)',
                          background: 'var(--bg-warm)',
                          fontFamily: 'inherit',
                          fontSize: '0.9rem',
                          color: essayCategory ? 'var(--text-dark)' : 'var(--text-muted)',
                          cursor: 'pointer',
                          appearance: 'none',
                          WebkitAppearance: 'none',
                          backgroundImage: `url("data:image/svg+xml;charset=UTF-8,%3csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24' fill='none' stroke='%232D3748' stroke-width='2.2' stroke-linecap='round' stroke-linejoin='round'%3e%3cpolyline points='6 9 12 15 18 9'%3e%3c/polyline%3e%3c/svg%3e")`,
                          backgroundRepeat: 'no-repeat',
                          backgroundPosition: 'right 0.9rem center',
                          backgroundSize: '1.1rem'
                        }}
                      >
                        <option value="" disabled>Select a category...</option>
                        {READING_ROOM_CATEGORIES.map((cat) => (
                          <option key={cat} value={cat}>
                            {cat}
                          </option>
                        ))}
                      </select>
                    </div>

                    {/* 2. Article URL */}
                    <div style={{ marginBottom: '1.3rem' }}>
                      <label style={{ display: 'flex', alignItems: 'center', gap: '0.35rem', fontSize: '0.8rem', fontWeight: 800, textTransform: 'uppercase', letterSpacing: '0.06em', color: 'var(--forest-deep)', marginBottom: '0.55rem', flexWrap: 'wrap' }}>
                        <span>Article URL (Substack, Medium, or LinkedIn)</span> <span style={{ color: '#E11D48' }}>*</span>
                      </label>
                      <input
                        type="url"
                        required
                        placeholder="Paste your article URL here..."
                        value={essayUrl}
                        onChange={(e) => {
                          const val = e.target.value
                          setEssayUrl(val)
                          if (val.trim().length > 10 && !isFetchingPreview) {
                            clearTimeout(window._essayFetchTimer)
                            window._essayFetchTimer = setTimeout(() => {
                              fetchArticleMetadata(val)
                            }, 600)
                          }
                        }}
                        onPaste={(e) => {
                          const pasted = e.clipboardData.getData('text')
                          if (pasted) {
                            setTimeout(() => fetchArticleMetadata(pasted), 50)
                          }
                        }}
                        onBlur={() => {
                          if (essayUrl && !essayTitle) {
                            fetchArticleMetadata(essayUrl)
                          }
                        }}
                        style={{
                          width: '100%',
                          padding: '0.75rem 1rem',
                          borderRadius: '12px',
                          border: '1.5px solid var(--border-warm)',
                          background: 'var(--bg-warm)',
                          fontFamily: 'inherit',
                          fontSize: '0.92rem'
                        }}
                      />
                    </div>

                    {/* Relevance Warning Notice */}
                    {relevanceWarning && (
                      <div style={{
                        background: 'rgba(239, 68, 68, 0.08)',
                        borderLeft: '3.5px solid #EF4444',
                        padding: '0.75rem 1rem',
                        borderRadius: '0 10px 10px 0',
                        marginBottom: '1.2rem',
                        fontSize: '0.84rem',
                        color: '#B91C1C',
                        lineHeight: 1.5
                      }}>
                        {relevanceWarning}
                      </div>
                    )}

                    {/* Fetch Status Messages (Zero emojis) */}
                    {isFetchingPreview && (
                      <div style={{ marginBottom: '1.2rem', fontSize: '0.84rem', color: 'var(--forest-deep)', display: 'flex', alignItems: 'center' }}>
                        <span>Extracting cover image, title and synopsis from {essayPlatform}...</span>
                      </div>
                    )}
                    {previewFetchStatus === 'success' && (
                      <div style={{ marginBottom: '1.2rem', fontSize: '0.84rem', color: '#059669', display: 'flex', alignItems: 'center' }}>
                        <span>Cover image and details extracted automatically. Here is how your card will appear:</span>
                      </div>
                    )}
                    {previewFetchStatus === 'fallback' && (
                      <div style={{ marginBottom: '1.2rem', fontSize: '0.84rem', color: 'var(--text-muted)', display: 'flex', alignItems: 'center' }}>
                        <span>Article recognized on {essayPlatform}. Card preview generated below:</span>
                      </div>
                    )}

                    {/* Live Preview Card */}
                    {(essayTitle || essayUrl) && (
                      <div style={{ marginBottom: '1.8rem' }}>
                        <div className="article-page-card" style={{ pointerEvents: 'none', transform: 'none', boxShadow: '0 4px 20px rgba(0,0,0,0.06)' }}>
                          <div className="article-card-cover-wrap" style={{ width: '100%', minWidth: '100%', maxWidth: '100%', height: '220px' }}>
                            <img
                              src={essayCoverImage || '/articles/article1.jpeg'}
                              alt="Preview"
                              className="article-card-cover-img"
                              onError={(e) => {
                                e.currentTarget.onerror = null
                                e.currentTarget.src = '/articles/article1.jpeg'
                              }}
                            />
                          </div>
                          <div className="article-card-body-content" style={{ padding: '1.4rem' }}>
                            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '0.5rem' }}>
                              <span className="article-category-badge">{essayCategory || 'LITERARY ESSAY'}</span>
                            </div>
                            <h3 className="article-card-title" style={{ fontSize: '1.15rem', marginBottom: '0.4rem' }}>
                              {essayTitle || 'Your Article Title'}
                            </h3>
                            <p className="article-card-teaser" style={{ fontSize: '0.85rem', marginBottom: '0.8rem', WebkitLineClamp: 2 }}>
                              {essayTeaser || 'Your essay teaser will appear here...'}
                            </p>
                            <div className="article-card-footer" style={{ marginTop: 'auto', paddingTop: '0.6rem' }}>
                              <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                                <UserAvatar
                                  src={userPhoto}
                                  name={essayAuthor || profile?.full_name || 'Simran Chaudhary'}
                                  size={24}
                                />
                                <span style={{ fontSize: '0.8rem', fontWeight: 600 }}>By {essayAuthor || profile?.full_name || 'Simran Chaudhary'}</span>
                              </div>
                              <span
                                className={`article-read-btn ${essayPlatform === 'Substack' ? 'article-read-substack' : ''}`}
                                style={{ fontSize: '0.8rem' }}
                              >
                                Read on {essayPlatform} ↗
                              </span>
                            </div>
                          </div>
                        </div>
                      </div>
                    )}

                    {/* Publication Notice */}
                    <p style={{
                      fontFamily: 'var(--font-heading)',
                      fontStyle: 'italic',
                      fontVariationSettings: "'SOFT' 100, 'WONK' 0",
                      fontSize: '1.05rem',
                      lineHeight: 1.6,
                      color: 'var(--forest-deep)',
                      margin: '1.2rem 0 1.6rem 0',
                      opacity: 0.9
                    }}>
                      <strong style={{ fontStyle: 'normal' }}>Note:</strong> Your article will be published directly in The Reading Room for all fellow readers to read and discover.
                    </p>

                    {/* Action Buttons */}
                    <div style={{ display: 'flex', gap: '0.9rem', alignItems: 'center' }}>
                      <button
                        type="submit"
                        className="btn-search-atelier"
                        disabled={!essayUrl.trim() || isFetchingPreview}
                        style={{
                          padding: '0.75rem 2.2rem',
                          fontSize: '0.92rem',
                          fontWeight: 700,
                          opacity: !essayUrl.trim() || isFetchingPreview ? 0.6 : 1,
                          cursor: !essayUrl.trim() || isFetchingPreview ? 'not-allowed' : 'pointer'
                        }}
                      >
                        Publish to The Reading Room
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setShowShareEssayForm(false)
                          setEssayUrl('')
                          setEssayTitle('')
                          setEssayTeaser('')
                          setEssayCoverImage('')
                          setPreviewFetchStatus(null)
                        }}
                        style={{
                          background: 'transparent',
                          border: '1px solid var(--border-warm)',
                          padding: '0.75rem 1.4rem',
                          borderRadius: '9999px',
                          cursor: 'pointer',
                          fontSize: '0.88rem'
                        }}
                      >
                        Cancel
                      </button>
                    </div>
                  </form>
                </div>
              )}

              {/* Empty State */}
              {readingRoomArticles.length === 0 ? (
                <div style={{ textAlign: 'center', padding: '4.5rem 1.5rem', background: 'var(--bg-surface)', borderRadius: '24px', border: '1px dashed var(--border-warm)', maxWidth: '980px', margin: '0 auto' }}>
                  <div style={{ fontSize: '2.5rem', marginBottom: '0.8rem' }}>✍️</div>
                  <p style={{ fontFamily: 'var(--font-heading)', fontSize: '1.4rem', color: 'var(--forest-deep)', marginBottom: '0.5rem' }}>
                    The Reading Room is quiet... for now.
                  </p>
                  <p style={{ fontSize: '0.92rem', color: 'var(--text-muted)', marginBottom: '1.5rem', maxWidth: '520px', margin: '0 auto 1.5rem auto' }}>
                    Share your Substack newsletter, book reflections, or Medium essays with fellow readers!
                  </p>
                  <div style={{ display: 'flex', justifyContent: 'center', gap: '0.8rem', flexWrap: 'wrap' }}>
                    <button
                      className="btn-search-atelier"
                      style={{ padding: '0.7rem 1.8rem', fontSize: '0.88rem' }}
                      onClick={() => {
                        setShowShareEssayForm(true)
                        if (!essayAuthor) {
                          setEssayAuthor(profile?.full_name || user?.user_metadata?.full_name || 'Simran Chaudhary')
                        }
                      }}
                    >
                      Share it with your fellow readers →
                    </button>
                    <button
                      type="button"
                      style={{ background: 'transparent', border: '1px solid var(--border-warm)', padding: '0.7rem 1.4rem', borderRadius: '9999px', cursor: 'pointer', fontSize: '0.85rem', color: 'var(--text-muted)' }}
                      onClick={() => setReadingRoomArticles(articlesData)}
                    >
                      Restore Default Articles
                    </button>
                  </div>
                </div>
              ) : (
                <div className="articles-page-grid">
                  {readingRoomArticles.map((article) => {
                    const isExternal = Boolean(article.url)
                    const platformName = article.platform || (isExternal ? 'Substack' : null)
                    const isSeedArticle = articlesData.some((a) => a.id === article.id)
                    const isOwnArticle = Boolean(
                      (user && article.author_id && article.author_id === user.id) ||
                      userArticles.some((a) => a.id === article.id) ||
                      (user && profile?.full_name && article.author === profile.full_name)
                    )
                    const canManage = !isSeedArticle && (isOwnArticle || isCreatorOrAdmin)

                    return (
                      <article
                        key={article.id}
                        className="article-page-card"
                        onClick={() => {
                          if (isExternal) {
                            window.open(article.url, '_blank', 'noopener,noreferrer')
                          } else {
                            handleOpenArticle(article)
                          }
                        }}
                        style={{ cursor: 'pointer', position: 'relative' }}
                      >
                        {article.coverImage && (
                          <div className="article-card-cover-wrap">
                            <img
                              src={article.coverImage}
                              alt={article.title}
                              className="article-card-cover-img"
                              style={article.coverPosition ? { objectPosition: article.coverPosition } : undefined}
                              loading="lazy"
                              onError={(e) => {
                                e.currentTarget.onerror = null
                                e.currentTarget.src = '/articles/article1.jpeg'
                              }}
                            />
                          </div>
                        )}

                        <div className="article-card-body-content">
                          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '0.9rem', gap: '0.5rem', flexWrap: 'wrap' }}>
                            <span className="article-category-badge">{article.category}</span>
                            <div style={{ display: 'flex', alignItems: 'center', gap: '0.8rem' }}>
                              {article.readTime && !platformName && (
                                <span style={{ fontSize: '0.8rem', color: 'var(--text-muted)', fontWeight: 600 }}>{article.readTime}</span>
                              )}
                              {canManage && (
                                <button
                                  type="button"
                                  onClick={(e) => {
                                    e.stopPropagation()
                                    if (window.confirm('Are you sure you want to remove this essay from The Reading Room?')) {
                                      handleDeleteReadingRoomArticle(article.id)
                                    }
                                  }}
                                  className="article-delete-btn"
                                  title="Remove essay from The Reading Room"
                                >
                                  ✕ Remove
                                </button>
                              )}
                            </div>
                          </div>

                          <h3 className="article-card-title">
                            {article.title}
                          </h3>

                          <p className="article-card-teaser">
                            {article.teaser}
                          </p>

                          <div className="article-card-footer">
                            <div style={{ display: 'flex', alignItems: 'center', gap: '0.6rem' }}>
                              <UserAvatar
                                src={getAuthorAvatar(article.author, article.avatar)}
                                name={article.author}
                                size={28}
                              />
                              <span style={{ fontSize: '0.84rem', fontWeight: 600, color: 'var(--text-dark)' }}>By {article.author}</span>
                            </div>

                            {isExternal ? (
                              <a
                                href={article.url}
                                target="_blank"
                                rel="noopener noreferrer"
                                className={`article-read-btn ${platformName === 'Substack' ? 'article-read-substack' : ''}`}
                                onClick={(e) => e.stopPropagation()}
                                style={{ textDecoration: 'none' }}
                              >
                                Read on {platformName} ↗
                              </a>
                            ) : (
                              <span className="article-read-btn">Read Full Article →</span>
                            )}
                          </div>
                        </div>
                      </article>
                    )
                  })}
                </div>
              )}
            </>
          ) : (
            <div className="article-reader-container">
              <button
                className="btn-back-authors"
                style={{ marginBottom: '2.2rem' }}
                onClick={handleCloseArticle}
              >
                ← Back to The Reading Room
              </button>

              <header className="article-reader-header">
                {(selectedArticle.readTime || selectedArticle.date) && (
                  <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem', marginBottom: '1.2rem', flexWrap: 'wrap' }}>
                    {selectedArticle.readTime && (
                      <span style={{ fontSize: '0.86rem', color: 'var(--text-muted)', fontWeight: 600 }}>{selectedArticle.readTime}</span>
                    )}
                    {selectedArticle.readTime && selectedArticle.date && (
                      <span style={{ color: 'var(--text-muted)', fontSize: '0.86rem' }}>•</span>
                    )}
                    {selectedArticle.date && (
                      <span style={{ fontSize: '0.86rem', color: 'var(--text-muted)' }}>{selectedArticle.date}</span>
                    )}
                  </div>
                )}

                <h1 className="article-reader-title">{selectedArticle.title}</h1>

                <div className="article-reader-author-strip">
                  <UserAvatar
                    src={getAuthorAvatar(selectedArticle.author, selectedArticle.avatar)}
                    name={selectedArticle.author}
                    size={46}
                    style={{
                      border: '2px solid var(--border-warm)',
                      boxShadow: '0 2px 8px rgba(0,0,0,0.06)'
                    }}
                  />
                  <div>
                    <div style={{ fontWeight: 800, color: 'var(--forest-deep)', fontSize: '0.98rem' }}>{selectedArticle.author}</div>
                    <div style={{ fontSize: '0.82rem', color: 'var(--text-muted)' }}>{getAuthorHeadline(selectedArticle.author, selectedArticle.role)}</div>
                  </div>
                </div>
              </header>

              {selectedArticle.coverImage && (
                <div className="article-reader-cover-wrap">
                  <img
                    src={selectedArticle.coverImage}
                    alt={selectedArticle.title}
                    className="article-reader-cover-img"
                    style={selectedArticle.coverPosition ? { objectPosition: selectedArticle.coverPosition } : undefined}
                  />
                  {selectedArticle.imageCaption && (
                    <p className="article-reader-image-caption">
                      <span>✦</span> {selectedArticle.imageCaption}
                    </p>
                  )}
                </div>
              )}

              <div className="article-reader-body">
                {Array.isArray(selectedArticle.content) && selectedArticle.content.length > 0 ? (
                  selectedArticle.content.map((block, idx) => {
                    if (block.type === 'lead') {
                      return <p key={idx} className="article-body-lead">{renderFormattedText(block.text)}</p>
                    }
                    if (block.type === 'heading') {
                      return <h2 key={idx} className="article-body-heading">{renderFormattedText(block.text)}</h2>
                    }
                    if (block.type === 'subheading') {
                      return <h3 key={idx} className="article-body-subheading">{renderFormattedText(block.text)}</h3>
                    }
                    if (block.type === 'quote') {
                      return (
                        <blockquote key={idx} className="article-body-pullquote">
                          “{renderFormattedText(block.text)}”
                        </blockquote>
                      )
                    }
                    if (block.type === 'center-quote') {
                      const extraSpacingClass = block.endOfSection || block.spacing === 'large' ? 'quote-end-of-section' : ''
                      return (
                        <div key={idx} className={`article-body-center-quote ${extraSpacingClass}`}>
                          <p className="center-quote-text">“{renderFormattedText(block.text)}”</p>
                          {block.author && <span className="center-quote-author">— {block.author}</span>}
                        </div>
                      )
                    }
                    if (block.type === 'box' || block.type === 'callout') {
                      return (
                        <div key={idx} className="article-body-box">
                          {renderFormattedText(block.text)}
                        </div>
                      )
                    }
                    if (block.type === 'note') {
                      return (
                        <div key={idx} className="article-body-note">
                          <div className="article-note-badge">
                            {block.title || 'From Simran To You'}
                          </div>
                          <p className="article-note-text">{renderFormattedText(block.text)}</p>
                        </div>
                      )
                    }
                    if (block.type === 'stat') {
                      return (
                        <div key={idx} className="article-body-stat">
                          <div className="article-stat-number">{block.number || block.stat}</div>
                          <div className="article-stat-label">{renderFormattedText(block.label || block.text)}</div>
                        </div>
                      )
                    }
                    if (block.type === 'versus') {
                      return (
                        <div key={idx} className="article-body-versus">
                          <div className="versus-col versus-left">
                            <span className="versus-pill">{block.leftLabel || '🧠 My Brain'}</span>
                            <p>{renderFormattedText(block.leftText || block.left)}</p>
                          </div>
                          <div className="versus-divider">VS</div>
                          <div className="versus-col versus-right">
                            <span className="versus-pill reality">{block.rightLabel || '🥱 Reality'}</span>
                            <p>{renderFormattedText(block.rightText || block.right)}</p>
                          </div>
                        </div>
                      )
                    }
                    if (block.type === 'step') {
                      return (
                        <div key={idx} className="article-body-step">
                          <div className="article-step-number">{block.step || idx + 1}</div>
                          <div className="article-step-content">
                            {block.title && <h4 className="article-step-title">{renderFormattedText(block.title)}</h4>}
                            <p className="article-step-text">{renderFormattedText(block.text)}</p>
                          </div>
                        </div>
                      )
                    }
                    if (block.type === 'definition') {
                      return (
                        <div key={idx} className="article-body-definition">
                          <div className="definition-header">
                            <span className="definition-term">{block.term}</span>
                            {block.pronunciation && <span className="definition-phonetic">/{block.pronunciation}/</span>}
                          </div>
                          <p className="definition-meaning">{renderFormattedText(block.meaning || block.text)}</p>
                        </div>
                      )
                    }
                    if (block.type === 'divider') {
                      return (
                        <div key={idx} className="article-body-divider">
                          <span>✦</span>
                          <span>✦</span>
                          <span>✦</span>
                        </div>
                      )
                    }
                    return <p key={idx} className="article-body-p">{renderFormattedText(block.text)}</p>
                  })
                ) : (
                  <div style={{ textAlign: 'center', padding: '3.5rem 1.5rem', background: 'var(--bg-surface-soft)', borderRadius: '24px', border: '1.5px solid var(--border-warm)', margin: '2rem 0' }}>
                    <p style={{ fontSize: '1.15rem', lineHeight: 1.7, color: 'var(--text-dark)', maxWidth: '680px', margin: '0 auto 2rem auto', fontStyle: 'italic' }}>
                      "{selectedArticle.teaser}"
                    </p>
                    {selectedArticle.url && (
                      <a
                        href={selectedArticle.url}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="btn-search-atelier"
                        style={{ padding: '0.85rem 2.4rem', fontSize: '0.96rem', fontWeight: 700, textDecoration: 'none', display: 'inline-flex', alignItems: 'center', gap: '0.5rem' }}
                      >
                        <span>Read Full Essay on {selectedArticle.platform || 'Substack'}</span>
                        <span>↗</span>
                      </a>
                    )}
                  </div>
                )}
              </div>

              {/* Reader Bottom Actions & Discovery */}
              <footer className="article-reader-footer">
                <div className="article-footer-card">
                  <p style={{ fontStyle: 'italic', color: 'var(--text-muted)', fontSize: '0.96rem', lineHeight: 1.7, marginBottom: '1.5rem' }}>
                    I hope you enjoyed your visit to <strong>The Reading Room</strong>. Deepen your reading journey by discovering celebrated books from our 15,000+ curated book library.
                  </p>
                  <div style={{ display: 'flex', gap: '0.9rem', flexWrap: 'wrap' }}>
                    <button
                      className="btn-search-atelier"
                      style={{ padding: '0.65rem 1.4rem', fontSize: '0.86rem' }}
                      onClick={handleCloseArticle}
                    >
                      ← Back to The Reading Room
                    </button>
                    <button
                      className="inspiration-chip-btn"
                      style={{ padding: '0.65rem 1.4rem', fontSize: '0.86rem' }}
                      onClick={() => {
                        navigateTo('home')
                      }}
                    >
                      Discover Your Next Read ↗
                    </button>
                  </div>
                </div>
              </footer>
            </div>
          )}
        </main>
      )}

      {/* ================= PAGE: ABOUT SHELFKNOWS ================= */}
      {currentPage === 'about' && (
        <main className="editorial-page-container">
          {/* Hero Header */}
          <div className="editorial-page-hero" style={{ marginBottom: '2.8rem', maxWidth: '100%', textAlign: 'center' }}>
            <h1 className="editorial-page-title about-mobile-heading" style={{ textAlign: 'center' }}>About ShelfKnows</h1>
            <p style={{ maxWidth: '100%', margin: 0, color: 'var(--text-dark)', lineHeight: 1.8, fontSize: '1.02rem' }}>
              ShelfKnows is an AI-powered book recommendation system where you can describe what's on your mind in everyday words and find books that match. Alongside personalized recommendations, you can build your own digital bookshelf, recommend books in <strong>The Community</strong>, and share or read personal reading stories in <strong>The Reading Room</strong>.
            </p>
          </div>

          {/* Section 1: Why ShelfKnows? */}
          <div id="why-we-built-shelfknows" style={{ marginBottom: '3.2rem' }}>
            <div style={{ textAlign: 'center', marginBottom: '1rem' }}>
              <h2 className="about-mobile-heading" style={{ fontFamily: 'var(--font-heading)', fontSize: '1.9rem', color: 'var(--forest-deep)', margin: 0 }}>
                Why ShelfKnows?
              </h2>
            </div>

            <div style={{
              maxWidth: '100%',
              margin: 0,
              textAlign: 'center'
            }}>
              <p style={{ color: 'var(--text-dark)', lineHeight: 1.8, fontSize: '1.02rem', marginBottom: '1.2rem', marginTop: 0 }}>
                As a reader, my desire to pick up a book usually comes from where I am in life — a mood, an unanswered question, or a skill I want to learn just out of curiosity.
              </p>
              <p style={{ color: 'var(--text-dark)', lineHeight: 1.8, fontSize: '1.02rem', marginBottom: '1.2rem' }}>
                Whenever things feel a bit stuck or aren't working out, I find myself looking for books on habits, focus, and ways to get back on track. And on days when I feel low, tired, or simply want to relax with a cup of chai, I just want a good story to get lost in — whether that's a warm, comforting read or a thrilling mystery.
              </p>
              <p style={{ color: 'var(--text-dark)', lineHeight: 1.8, fontSize: '1.02rem', marginBottom: '1.2rem' }}>
                The funny thing is, in all these moments, I rarely know an exact book title or author. I just know what I'm going through, how I want to feel, or what I need help with.
              </p>
              <p style={{ color: 'var(--text-dark)', lineHeight: 1.8, fontSize: '1.02rem', marginBottom: '1.2rem' }}>
                I wanted a place where I don't have to worry about search keywords or book titles — where I can just type whatever is on my mind in my own everyday words, whether it's a feeling, a goal, a mood, or a phase of life, and find real, thoughtful books that actually fit that moment.
              </p>
              <p style={{ color: 'var(--text-dark)', lineHeight: 1.8, fontSize: '1.02rem', marginBottom: '1.2rem' }}>
                That's why I built <strong>ShelfKnows</strong> — an AI-powered book recommendation platform where I can just type something as simple as <strong>"feeling burnt out and need a warm, hopeful read"</strong> — and it discovers books that match the vibe.
              </p>
              <p style={{ color: 'var(--text-dark)', lineHeight: 1.8, fontSize: '1.02rem', margin: 0 }}>
                And beyond finding books, it's also a quiet little corner to save my favorites to my personal shelf, recommend books and talk about stories with other readers in <strong>The Community</strong>, and share my reading experiences and how books have shaped my life in <strong>The Reading Room</strong>.
              </p>
            </div>
          </div>

          {/* Section 2: How It Works */}
          <div id="how-it-works" style={{ marginBottom: '3.5rem' }}>
            <div
              className="arch-story-card"
              style={{
                display: 'grid',
                gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 340px), 1fr))',
                gap: '2.2rem',
                alignItems: 'center',
                marginBottom: '2rem'
              }}
            >
              <div>
                <h2 className="about-mobile-heading" style={{ fontFamily: 'var(--font-heading)', fontSize: '1.9rem', color: 'var(--forest-deep)', margin: '0 0 0.85rem 0' }}>
                  How Does It Work?
                </h2>
                <p style={{ fontSize: '1.02rem', color: 'var(--text-muted)', margin: 0, lineHeight: 1.75 }}>
                  Instead of searching by exact titles or authors, just describe the mood, feeling, or kind of story you're craving in your own everyday words. ShelfKnows understands the meaning behind your thought and finds books that truly match that vibe.
                </p>
              </div>

              <div style={{
                background: 'var(--bg-warm)',
                border: '1px solid var(--border-warm)',
                borderRadius: '16px',
                padding: '1.4rem 1.6rem',
                margin: 0
              }}>
                <div style={{ fontSize: '0.8rem', fontWeight: 800, textTransform: 'uppercase', letterSpacing: '0.08em', color: 'var(--forest-deep)', marginBottom: '0.75rem' }}>
                  Instead of rigid keywords, you can literally search:
                </div>
                <div style={{ display: 'flex', flexDirection: 'column', gap: '0.65rem' }}>
                  {samplePrompts.map((example, idx) => (
                    <div
                      key={idx}
                      onClick={() => onChipClick(example)}
                      style={{
                        background: '#FFFFFF',
                        border: '1px solid var(--border-warm)',
                        borderRadius: '10px',
                        padding: '0.75rem 1.15rem',
                        fontSize: '0.94rem',
                        color: 'var(--forest-deep)',
                        fontStyle: 'italic',
                        cursor: 'pointer',
                        transition: 'all 0.2s ease',
                        display: 'flex',
                        flexWrap: 'wrap',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        gap: '0.65rem 1rem'
                      }}
                      onMouseEnter={(e) => {
                        e.currentTarget.style.borderColor = 'var(--forest-deep)'
                        e.currentTarget.style.transform = 'translateX(4px)'
                      }}
                      onMouseLeave={(e) => {
                        e.currentTarget.style.borderColor = 'var(--border-warm)'
                        e.currentTarget.style.transform = 'translateX(0)'
                      }}
                    >
                      <span>“{example}”</span>
                      <span style={{ fontSize: '0.8rem', color: 'var(--forest-deep)', fontWeight: 700, fontStyle: 'normal', flexShrink: 0 }}>Try this ➔</span>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          </div>


          {/* Section: A Note from the Creator */}
          <div id="creator-note" style={{ marginBottom: '4rem' }}>
            <div className="literary-quote-atelier" style={{ margin: '0 auto', maxWidth: '840px', padding: '1rem 1.5rem' }}>
              <div className="quote-badge-pill">
                <span>A Note from the Creator</span>
              </div>

              <div style={{ maxWidth: '800px', textAlign: 'center', width: '100%' }}>
                <p
                  className="literary-quote-text"
                  style={{
                    fontSize: '1.26rem',
                    lineHeight: 1.72,
                    marginBottom: '1.6rem',
                    maxWidth: '100%'
                  }}
                >
                  “At the end of the day, a good book is like a quiet conversation that changes you just a little bit. I hope ShelfKnows leads you to a story that stays with you long after the last page. Happy reading.”
                </p>

                <div className="literary-quote-author">
                  — SIMRAN CHAUDHARY
                </div>
              </div>
            </div>
          </div>

          {/* Section 5: Frequently Asked Questions */}
          <div style={{ marginBottom: '3.5rem' }}>
            <div className="arch-story-card">
              <h2 className="arch-card-title about-mobile-heading" style={{ marginBottom: '1.8rem' }}>
                Frequently Asked Questions
              </h2>

              <div className="arch-faq-list">
                {[
                  {
                    q: "How detailed or specific can my search prompt be?",
                    a: "As detailed as you want! You can type a mood, a feeling, or a situation you are going through — like 'feeling burnt out and need a warm, hopeful read' or 'a quiet, emotional story for a rainy night'. You don't have to worry about picking the right keywords; just write it the way you'd tell a friend."
                  },
                  {
                    q: "Can I search for exact book titles and authors as well?",
                    a: "Yes, of course! Even though ShelfKnows is built for searching by mood and feeling, it still handles regular searches too — so if you already have a title like 'The Alchemist' or an author like 'Agatha Christie' in mind, you can search for them directly."
                  },
                  {
                    q: "How does 'My Shelf' work, and can I access it across devices?",
                    a: "You can save any book you like using the 'Save to My Shelf' button. If you're browsing without an account, your saved books stay in your browser. And if you sign up for a free account, your shelf stays saved and synced across your phone, tablet, and laptop whenever you log in."
                  },
                  {
                    q: "Can I recommend books or share my own writing on ShelfKnows?",
                    a: "Yes! ShelfKnows is made for readers to share with each other. You can recommend a book you loved in The Community, or share a link to your own article or Substack post in The Reading Room."
                  }
                ].map((faq, idx) => (
                  <div key={idx} className="arch-faq-item">
                    <button className="arch-faq-question" onClick={() => toggleArchFaq(idx)}>
                      <span>{faq.q}</span>
                      <span className={`arch-faq-chevron ${openArchFaq === idx ? 'open' : ''}`}>▼</span>
                    </button>
                    {openArchFaq === idx && (
                      <div className="arch-faq-answer">
                        {faq.a}
                      </div>
                    )}
                  </div>
                ))}
              </div>
            </div>
          </div>

          {/* Section 7: Bottom CTA Banner */}
          <div className="arch-cta-banner">
            <h3 className="arch-cta-title">Ready to Find Your Next Read?</h3>
            <p className="arch-cta-subtitle">
              Describe a mood, a favorite storyline, or a feeling, and let ShelfKnows find your next reading obsession.
            </p>
            <button
              className="arch-cta-btn"
              onClick={() => navigateTo('home')}
            >
              Try a Search Now
            </button>
          </div>
        </main>
      )}

      {/* ================= PAGE: DEDICATED READER PROFILE ================= */}
      {currentPage === 'profile' && (
        <main className="editorial-page-container profile-page-container">
          {!user ? (
            <div style={{ textAlign: 'center', padding: '5rem 1.5rem', background: 'var(--bg-surface)', borderRadius: '24px', border: '1.5px solid var(--border-warm)', maxWidth: '580px', margin: '3rem auto' }}>
              <div style={{ fontSize: '3rem', marginBottom: '1rem' }}>🕯️</div>
              <h2 style={{ fontFamily: 'var(--font-heading)', fontSize: '2rem', color: 'var(--forest-deep)', marginBottom: '0.6rem' }}>
                Reader Sanctuary
              </h2>
              <p style={{ color: 'var(--text-muted)', fontSize: '0.92rem', lineHeight: 1.6, marginBottom: '1.8rem' }}>
                Please sign in to access your personal reading shelf, track books you are currently reading, link your published essays, and save memorable passages.
              </p>
              <button
                className="btn-search-atelier"
                onClick={() => {
                  setAuthMode('signin')
                  setShowAuthModal(true)
                }}
              >
                Sign In to Open Profile
              </button>
            </div>
          ) : (
            <>
              {/* Profile Context Header */}
              <div style={{
                textAlign: 'center',
                marginTop: '0.2rem',
                marginBottom: '1.5rem',
                padding: '0 0.25rem'
              }}>
                <h1 style={{
                  fontFamily: 'var(--font-heading)',
                  fontSize: '1.9rem',
                  fontWeight: 700,
                  color: 'var(--forest-deep)',
                  margin: 0,
                  lineHeight: 1.2
                }}>
                  The Reader’s Desk
                </h1>
                <p style={{
                  fontSize: '0.78rem',
                  letterSpacing: '0.12em',
                  textTransform: 'uppercase',
                  fontWeight: 700,
                  color: 'var(--text-muted)',
                  margin: '0.3rem 0 0 0'
                }}>
                  Your Profile
                </p>
              </div>

              {/* Profile Identity Card */}
              <div className="profile-hero-card">
                <div className="profile-identity-group">
                  <UserAvatar
                    src={userPhoto}
                    name={profile?.full_name || user?.user_metadata?.full_name || (user ? 'Reader' : 'Simran Chaudhary')}
                    size={120}
                    className="profile-avatar-large"
                  />
                  <div className="profile-info-block">
                    <h1 className="profile-name-title">
                      {profile?.full_name || user?.user_metadata?.full_name || 'Reader'}
                    </h1>
                    <div style={{ fontSize: '0.92rem', color: 'var(--forest-deep)', fontWeight: 600, marginTop: '0.2rem', marginBottom: '0.25rem' }}>
                      {profile?.headline || user?.user_metadata?.headline || 'Reader & Story Explorer'}
                    </div>
                    <div className="profile-email-sub">
                      {user?.email}
                    </div>

                    {/* Clean controls right below email: Edit Profile & Sign Out */}
                    <div className="profile-actions-inline">
                      <button
                        type="button"
                        onClick={() => {
                          setEditName(profile?.full_name || user?.user_metadata?.full_name || '')
                          setEditEmail(user?.email || profile?.email || 'simranch0799@gmail.com')
                          setEditPhoto(userPhoto || null)
                          setEditHeadline(profile?.headline || user?.user_metadata?.headline || profile?.bio || '')
                          setShowEditProfileModal(true)
                        }}
                        className="profile-edit-btn"
                      >
                        Edit Profile
                      </button>

                      <button
                        type="button"
                        onClick={() => {
                          setIsRecoveryFlow(false)
                          setChangePasswordView('change')
                          setResetEmailInput(user?.email || '')
                          setCurrentPassword('')
                          setNewPassword('')
                          setConfirmPassword('')
                          setResetPasswordError(null)
                          setResetPasswordSuccess(false)
                          setResetLinkSentMsg(null)
                          setShowResetPasswordModal(true)
                        }}
                        className="profile-edit-btn"
                      >
                        Change Password
                      </button>

                      <button
                        onClick={handleSignOut}
                        className="profile-signout-btn"
                      >
                        Sign Out
                      </button>
                    </div>
                  </div>
                </div>
              </div>

              {/* Main Tabs Navigation */}
              <div className="profile-tabs-nav">
                <button
                  className={`profile-tab-btn ${profileActiveTab === 'shelf' ? 'active' : ''}`}
                  onClick={() => setProfileActiveTab('shelf')}
                >
                  <span>Your Shelf</span>
                  <span className="profile-tab-counter">{savedBooks.length}</span>
                </button>

                <button
                  className={`profile-tab-btn ${profileActiveTab === 'writing' ? 'active' : ''}`}
                  onClick={() => setProfileActiveTab('writing')}
                >
                  <span>Your Shared Articles</span>
                  <span className="profile-tab-counter">{userArticles.length}</span>
                </button>

                <button
                  className={`profile-tab-btn ${profileActiveTab === 'quotes' ? 'active' : ''}`}
                  onClick={() => setProfileActiveTab('quotes')}
                >
                  <span>Your Favorite Lines & Quotes</span>
                  <span className="profile-tab-counter">{userQuotes.length}</span>
                </button>
              </div>

              {/* TAB 1: THE PERSONAL SHELF */}
              {profileActiveTab === 'shelf' && (
                <div>
                  {/* Shelf Sub-Filters */}
                  <div className="shelf-subfilters-bar">
                    <button
                      className={`shelf-subfilter-btn ${shelfFilter === 'all' ? 'active' : ''}`}
                      onClick={() => setShelfFilter('all')}
                    >
                      All Books ({savedBooks.length})
                    </button>
                    <button
                      className={`shelf-subfilter-btn ${shelfFilter === 'saved' ? 'active' : ''}`}
                      onClick={() => setShelfFilter('saved')}
                    >
                      Want to Read ({savedBooks.filter(b => (shelfBooksStatus[b.title] || 'saved') === 'saved').length})
                    </button>
                    <button
                      className={`shelf-subfilter-btn ${shelfFilter === 'reading' ? 'active' : ''}`}
                      onClick={() => setShelfFilter('reading')}
                    >
                      Currently Reading ({savedBooks.filter(b => shelfBooksStatus[b.title] === 'reading').length})
                    </button>
                    <button
                      className={`shelf-subfilter-btn ${shelfFilter === 'finished' ? 'active' : ''}`}
                      onClick={() => setShelfFilter('finished')}
                    >
                      Already Read ({savedBooks.filter(b => shelfBooksStatus[b.title] === 'finished').length})
                    </button>
                  </div>

                  {/* Books List / Grid */}
                  {savedBooks.filter(b => shelfFilter === 'all' || (shelfBooksStatus[b.title] || 'saved') === shelfFilter).length === 0 ? (
                    <div style={{ textAlign: 'center', padding: '4.5rem 1.5rem', background: 'var(--bg-surface)', borderRadius: '20px', border: '1px dashed var(--border-warm)' }}>
                      <div style={{ fontSize: '2.5rem', marginBottom: '0.8rem' }}>📖</div>
                      <p style={{ fontFamily: 'var(--font-heading)', fontSize: '1.3rem', color: 'var(--forest-deep)', marginBottom: '0.4rem' }}>
                        {shelfFilter === 'all'
                          ? 'Your reading shelf is currently empty.'
                          : `No books marked as "${shelfFilter === 'saved' ? 'Want to Read' : shelfFilter === 'reading' ? 'Currently Reading' : 'Already Read'}".`}
                      </p>
                      <p style={{ fontSize: '0.9rem', color: 'var(--text-muted)', marginBottom: '1.4rem' }}>
                        Discover books that resonate with you, and bookmark the ones you want to pick up next.
                      </p>
                      <button
                        className="btn-search-atelier"
                        style={{ padding: '0.65rem 1.8rem', fontSize: '0.88rem' }}
                        onClick={() => navigateTo('home')}
                      >
                        Find Your Next Read →
                      </button>
                    </div>
                  ) : (
                    <div className="profile-shelf-grid">
                      {savedBooks
                        .filter(b => shelfFilter === 'all' || (shelfBooksStatus[b.title] || 'saved') === shelfFilter)
                        .map((book, idx) => (
                          <div key={idx} className={`profile-book-card ${openStatusMenuBook === book.title ? 'dropdown-open' : ''}`}>
                            <button
                              type="button"
                              className="profile-book-remove-btn"
                              onClick={() => toggleSaveBook(book)}
                              title="Remove from your shelf"
                            >
                              Remove
                            </button>

                            {book.image_url ? (
                              <img src={book.image_url} alt={book.title} className="profile-book-cover" />
                            ) : (
                              <div className="profile-book-cover-fallback">📖</div>
                            )}

                            <div className="profile-book-info">
                              <div className="profile-book-genre">{book.published_year ? `Published ${book.published_year}` : 'Saved Read'}</div>
                              <div
                                className="profile-book-title"
                                onClick={() => setSelectedBook(book)}
                              >
                                {book.title}
                              </div>
                              <div className="profile-book-author">By {book.authors}</div>

                              <div className="profile-book-status-row">
                                <span className="profile-status-external-label">Reading Status:</span>
                                <div className="profile-status-dropdown-wrap">
                                  <button
                                    type="button"
                                    className="profile-status-dropdown-trigger"
                                    onClick={(e) => {
                                      e.stopPropagation()
                                      setOpenStatusMenuBook(openStatusMenuBook === book.title ? null : book.title)
                                    }}
                                    title="Click to change reading status"
                                  >
                                    <span className="profile-status-trigger-value">
                                      {(shelfBooksStatus[book.title] || 'saved') === 'reading'
                                        ? 'Currently Reading'
                                        : (shelfBooksStatus[book.title] || 'saved') === 'finished'
                                          ? 'Already Read'
                                          : 'Want to Read'}
                                    </span>
                                    <span className="profile-status-trigger-arrow">
                                      {openStatusMenuBook === book.title ? '▴' : '▾'}
                                    </span>
                                  </button>

                                  {openStatusMenuBook === book.title && (
                                    <div className="profile-status-menu" onClick={(e) => e.stopPropagation()}>
                                      <button
                                        type="button"
                                        className={`profile-status-menu-item ${(shelfBooksStatus[book.title] || 'saved') === 'saved' ? 'active' : ''}`}
                                        onClick={() => {
                                          setBookShelfStatus(book.title, 'saved')
                                          setOpenStatusMenuBook(null)
                                        }}
                                      >
                                        <span>Want to Read</span>
                                        {(shelfBooksStatus[book.title] || 'saved') === 'saved' && (
                                          <span className="profile-status-check">✓</span>
                                        )}
                                      </button>

                                      <button
                                        type="button"
                                        className={`profile-status-menu-item ${(shelfBooksStatus[book.title] || 'saved') === 'reading' ? 'active' : ''}`}
                                        onClick={() => {
                                          setBookShelfStatus(book.title, 'reading')
                                          setOpenStatusMenuBook(null)
                                        }}
                                      >
                                        <span>Currently Reading</span>
                                        {(shelfBooksStatus[book.title] || 'saved') === 'reading' && (
                                          <span className="profile-status-check">✓</span>
                                        )}
                                      </button>

                                      <button
                                        type="button"
                                        className={`profile-status-menu-item ${(shelfBooksStatus[book.title] || 'saved') === 'finished' ? 'active' : ''}`}
                                        onClick={() => {
                                          setBookShelfStatus(book.title, 'finished')
                                          setOpenStatusMenuBook(null)
                                        }}
                                      >
                                        <span>Already Read</span>
                                        {(shelfBooksStatus[book.title] || 'saved') === 'finished' && (
                                          <span className="profile-status-check">✓</span>
                                        )}
                                      </button>
                                    </div>
                                  )}
                                </div>
                              </div>
                            </div>
                          </div>
                        ))}
                    </div>
                  )}
                </div>
              )}

              {/* TAB 2: WRITING CORNER */}
              {profileActiveTab === 'writing' && (
                <div>
                  <div className="profile-section-topbar" style={{ marginBottom: '1.8rem' }}>
                    <div>
                      <h3 style={{ fontFamily: 'var(--font-heading)', fontSize: '1.4rem', color: 'var(--forest-deep)', margin: 0 }}>
                        Your Shared Articles
                      </h3>
                      <p style={{ fontSize: '0.88rem', color: 'var(--text-muted)', margin: '0.3rem 0 0 0' }}>
                        All the reading reflections you've shared in The Reading Room.
                      </p>
                    </div>
                  </div>

                  {/* Articles Grid */}
                  {userArticles.length === 0 ? (
                    <div style={{ textAlign: 'center', padding: '4.5rem 1.5rem', background: 'var(--bg-surface)', borderRadius: '20px', border: '1px dashed var(--border-warm)' }}>
                      <div style={{ fontSize: '2.5rem', marginBottom: '0.8rem' }}>✍️</div>
                      <p style={{ fontFamily: 'var(--font-heading)', fontSize: '1.3rem', color: 'var(--forest-deep)', marginBottom: '0.4rem' }}>
                        No articles or essays shared yet.
                      </p>
                      <p style={{ fontSize: '0.9rem', color: 'var(--text-muted)', marginBottom: '1.4rem' }}>
                        Share your published thoughts, reviews, or Substack essays with fellow readers in The Reading Room.
                      </p>
                      <button
                        className="btn-search-atelier"
                        style={{ padding: '0.65rem 1.8rem', fontSize: '0.88rem' }}
                        onClick={() => {
                          navigateTo('articles')
                          setShowShareEssayForm(true)
                          window.scrollTo({ top: 0, behavior: 'smooth' })
                        }}
                      >
                        Share an Article in The Reading Room →
                      </button>
                    </div>
                  ) : (
                    <div className="profile-articles-grid">
                      {userArticles.map((art) => (
                        <div key={art.id} className="profile-article-card">
                          <div>
                            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '0.8rem' }}>
                              <span className={`profile-platform-tag profile-platform-${art.platform?.toLowerCase().replace(/\s+/g, '') || 'other'}`}>
                                {art.platform || 'Article'}
                              </span>
                              <span style={{ fontSize: '0.76rem', color: 'var(--text-muted)' }}>
                                {art.date}
                              </span>
                            </div>

                            <h4 style={{ fontFamily: 'var(--font-heading)', fontSize: '1.2rem', color: 'var(--forest-deep)', margin: '0 0 0.5rem 0', lineHeight: 1.35 }}>
                              {art.title}
                            </h4>

                            <div style={{ fontSize: '0.78rem', color: 'var(--text-muted)', textOverflow: 'ellipsis', overflow: 'hidden', whiteSpace: 'nowrap' }}>
                              {art.url}
                            </div>
                          </div>

                          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', paddingTop: '0.8rem', borderTop: '1px solid var(--border-warm)' }}>
                            <a
                              href={art.url}
                              target="_blank"
                              rel="noopener noreferrer"
                              style={{
                                color: art.platform === 'Substack' ? '#FF6719' : 'var(--forest-deep)',
                                textDecoration: 'none',
                                fontSize: '0.84rem',
                                fontWeight: art.platform === 'Substack' ? 800 : 700,
                                display: 'inline-flex',
                                alignItems: 'center',
                                gap: '0.35rem'
                              }}
                            >
                              <span>Read on {art.platform}</span>
                              <span style={{ fontSize: '0.9rem' }}>↗</span>
                            </a>

                            <button
                              onClick={() => handleDeleteArticle(art.id)}
                              style={{
                                background: 'transparent',
                                border: 'none',
                                color: '#DC2626',
                                fontSize: '0.78rem',
                                fontWeight: 600,
                                cursor: 'pointer',
                                padding: '0.2rem 0.4rem'
                              }}
                              title="Remove article"
                            >
                              Remove
                            </button>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}

              {/* TAB 3: FAVORITE BOOK QUOTES */}
              {profileActiveTab === 'quotes' && (
                <div>
                  <div className="profile-section-topbar" style={{ marginBottom: '1.8rem' }}>
                    <div>
                      <h3 style={{ fontFamily: 'var(--font-heading)', fontSize: '1.4rem', color: 'var(--forest-deep)', margin: 0 }}>
                        Your Favorite Lines & Quotes
                      </h3>
                      <p style={{ fontSize: '0.88rem', color: 'var(--text-muted)', margin: '0.3rem 0 0 0' }}>
                        All your favourite lines and quotes you've shared in The Community.
                      </p>
                    </div>
                  </div>

                  {/* Quotes Grid */}
                  {userQuotes.length === 0 ? (
                    <div style={{ textAlign: 'center', padding: '4.5rem 1.5rem', background: 'var(--bg-surface)', borderRadius: '20px', border: '1px dashed var(--border-warm)' }}>
                      <div style={{ fontSize: '2.5rem', marginBottom: '0.8rem' }}>🕯️</div>
                      <p style={{ fontFamily: 'var(--font-heading)', fontSize: '1.3rem', color: 'var(--forest-deep)', marginBottom: '0.4rem' }}>
                        No quotes or memorable lines yet.
                      </p>
                      <p style={{ fontSize: '0.9rem', color: 'var(--text-muted)', marginBottom: '1.4rem' }}>
                        Recommend a book in The Community and share the lines that stayed with you.
                      </p>
                      <button
                        className="btn-search-atelier"
                        style={{ padding: '0.65rem 1.8rem', fontSize: '0.88rem' }}
                        onClick={() => {
                          navigateTo('community')
                          setShowCommunityForm(true)
                          window.scrollTo({ top: 0, behavior: 'smooth' })
                        }}
                      >
                        Share a Favorite Quote in The Community →
                      </button>
                    </div>
                  ) : (
                    <div className="profile-quotes-grid">
                      {userQuotes.map((q) => (
                        <div key={q.id} className="profile-quote-card">
                          <span className="profile-quote-mark">“</span>
                          <div className="profile-quote-text">
                            "{q.quote}"
                          </div>

                          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-end', paddingTop: '0.8rem', borderTop: '1px solid var(--border-warm)' }}>
                            <div>
                              <div className="profile-quote-author">
                                — {q.author || 'Unknown Author'}
                              </div>
                              {q.book && (
                                <div className="profile-quote-book">
                                  from {q.book}
                                </div>
                              )}
                            </div>

                            <button
                              onClick={() => handleDeleteQuote(q.id)}
                              style={{
                                background: 'transparent',
                                border: 'none',
                                color: '#DC2626',
                                fontSize: '0.78rem',
                                fontWeight: 600,
                                cursor: 'pointer',
                                padding: '0.2rem 0.4rem'
                              }}
                              title="Delete quote"
                            >
                              Remove
                            </button>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}
            </>
          )}
        </main>
      )}

      {/* ================= PAGE: THE READER COMMUNITY ================= */}
      {currentPage === 'community' && (
        <main className="editorial-page-container">
          {/* Hero Header */}
          <div className="editorial-page-hero" style={{ marginBottom: '3.5rem', textAlign: 'center' }}>
            <h1 className="editorial-page-title">
              The ShelfKnows Community
            </h1>

            <p className="editorial-page-subtitle" style={{ maxWidth: '680px', margin: '0 auto 2.2rem auto', fontSize: '1.08rem', lineHeight: 1.8 }}>
              A shared space where book lovers discover new reads through each other, and chat about the lines that stayed with them.
            </p>

            <div>
              <button
                className="btn-search-atelier"
                onClick={() => {
                  if (!requireAuthPrompt('Please sign in or create an account to recommend a book.')) return
                  setShowCommunityForm(!showCommunityForm)
                }}
                style={{ padding: '0.85rem 2.2rem', fontSize: '0.94rem', fontWeight: 700 }}
              >
                {showCommunityForm ? '✕ Close Form' : 'Recommend a Book to Fellow Readers →'}
              </button>
            </div>
          </div>

          {/* Expandable Form: Share a Book with Community */}
          {showCommunityForm && (
            <div className="recommend-card-box" style={{ marginBottom: '3.5rem', animation: 'fadeIn 0.3s ease' }}>
              <form onSubmit={handleCreateCommunityPost}>
                <div style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  paddingBottom: '1.2rem',
                  marginBottom: '2rem',
                  borderBottom: '1.5px solid var(--border-warm)'
                }}>
                  <div style={{ display: 'flex', alignItems: 'center' }}>
                    <h3 style={{
                      fontFamily: 'var(--font-heading)',
                      fontSize: '1.35rem',
                      color: 'var(--forest-deep)',
                      margin: 0
                    }}>
                      Talk About Your Favorite Books with the Community ❤️
                    </h3>
                  </div>
                  <button
                    type="button"
                    onClick={() => setShowCommunityForm(false)}
                    style={{ background: 'transparent', border: 'none', cursor: 'pointer', fontSize: '1.2rem', color: 'var(--text-muted)' }}
                  >
                    ✕
                  </button>
                </div>

                {/* 2x2 Symmetrical Grid: 4 Input Boxes */}
                <div className="recommend-grid-even" style={{ gap: '1.6rem 1.5rem', marginBottom: '1.8rem' }}>
                  {/* Box 1: Book Title */}
                  <div>
                    <label className="recommend-label">
                      <span>Book Title</span> <span style={{ color: '#E11D48' }}>*</span>
                    </label>
                    <input
                      type="text"
                      required
                      className="recommend-input"
                      placeholder="e.g. Atomic Habits"
                      value={commBookTitle}
                      onChange={(e) => setCommBookTitle(e.target.value)}
                    />
                  </div>

                  {/* Box 2: Author Name */}
                  <div>
                    <label className="recommend-label">
                      <span>Author Name</span> <span style={{ color: 'var(--text-muted)', fontWeight: 400 }}>(Optional)</span>
                    </label>
                    <input
                      type="text"
                      className="recommend-input"
                      placeholder="e.g. James Clear"
                      value={commBookAuthor}
                      onChange={(e) => setCommBookAuthor(e.target.value)}
                    />
                  </div>

                  {/* Box 3: Genre */}
                  <div>
                    <label className="recommend-label">
                      <span>Genre</span> <span style={{ color: '#E11D48' }}>*</span>
                    </label>
                    <select
                      required
                      className="recommend-input"
                      value={commGenre}
                      onChange={(e) => setCommGenre(e.target.value)}
                    >
                      <option value="" disabled>Select a Genre...</option>
                      {COMMUNITY_GENRES.map((g) => (
                        <option key={g} value={g}>{g}</option>
                      ))}
                    </select>
                  </div>

                  {/* Box 4: Favorite Quote */}
                  <div>
                    <label className="recommend-label">
                      <span>Favorite Line / Quote</span> <span style={{ color: 'var(--text-muted)', fontWeight: 400 }}>(Optional)</span>
                    </label>
                    <input
                      type="text"
                      className="recommend-input"
                      placeholder='e.g. "1% better every day."'
                      value={commQuote}
                      onChange={(e) => setCommQuote(e.target.value)}
                      style={{ fontStyle: 'italic' }}
                    />
                  </div>
                </div>

                {/* Row 3: Why it stayed with you */}
                <div style={{ marginBottom: '2rem' }}>
                  <label style={{ display: 'block', fontSize: '0.8rem', fontWeight: 800, textTransform: 'uppercase', letterSpacing: '0.06em', color: 'var(--forest-deep)', marginBottom: '0.55rem' }}>
                    A few words on this read <span style={{ color: '#E11D48' }}>*</span>
                  </label>
                  <textarea
                    rows={5}
                    required
                    className="recommend-textarea"
                    placeholder="Tell us like you're recommending it to a friend — did it change your perspective or make you smile? No fancy review needed, just your honest thoughts..."
                    value={commWhyLoved}
                    onChange={(e) => setCommWhyLoved(e.target.value)}
                  />
                </div>

                {/* Row 4: Your Name & Reader Headline */}
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(240px, 1fr))', gap: '1.2rem', marginBottom: '1.6rem' }}>
                  <div>
                    <label className="recommend-label">
                      <span>Your Name</span> <span style={{ color: 'var(--text-muted)', fontWeight: 400 }}>(Optional)</span>
                    </label>
                    <input
                      type="text"
                      className="recommend-input"
                      placeholder="e.g. Simran Chaudhary"
                      value={commAuthorName}
                      onChange={(e) => setCommAuthorName(e.target.value)}
                    />
                  </div>

                  <div>
                    <label className="recommend-label">
                      <span>Reader Headline</span> <span style={{ color: 'var(--text-muted)', fontWeight: 400 }}>(Optional)</span>
                    </label>
                    <input
                      type="text"
                      className="recommend-input"
                      placeholder="e.g. Student, Software Engineer, Avid Reader"
                      value={commAuthorRole}
                      onChange={(e) => setCommAuthorRole(e.target.value)}
                    />
                  </div>
                </div>

                <p style={{
                  fontFamily: 'var(--font-heading)',
                  fontStyle: 'italic',
                  fontVariationSettings: "'SOFT' 100, 'WONK' 0",
                  fontSize: '1.05rem',
                  lineHeight: 1.6,
                  color: 'var(--forest-deep)',
                  margin: '0.6rem 0 2.2rem 0',
                  opacity: 0.9
                }}>
                  <strong style={{ fontStyle: 'normal' }}>Note:</strong> Your recommendation will be published directly on this community feed with your chosen name — and top-rated picks may even be featured on our Home page under <em>&ldquo;Top Rated Books from the ShelfKnows Community.&rdquo;</em>
                </p>

                {/* Actions */}
                <div style={{ display: 'flex', gap: '1rem', alignItems: 'center' }}>
                  <button
                    type="submit"
                    className="btn-search-atelier"
                    style={{ padding: '0.85rem 2.4rem', fontSize: '0.96rem', fontWeight: 700 }}
                  >
                    Share with the Community
                  </button>
                  <button
                    type="button"
                    onClick={() => setShowCommunityForm(false)}
                    style={{
                      background: 'transparent',
                      border: '1.5px solid var(--border-warm)',
                      padding: '0.85rem 1.8rem',
                      borderRadius: '9999px',
                      cursor: 'pointer',
                      fontSize: '0.92rem',
                      fontWeight: 600,
                      color: 'var(--text-muted)'
                    }}
                  >
                    Cancel
                  </button>
                </div>
              </form>
            </div>
          )}

          {/* Genre Filter Pills */}
          <div style={{ width: '100%', margin: '0 auto 2.2rem auto' }}>
            <div style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              marginBottom: '0.85rem',
              flexWrap: 'wrap',
              gap: '0.5rem'
            }}>
              <span style={{ fontSize: '0.78rem', textTransform: 'uppercase', fontWeight: 800, letterSpacing: '0.08em', color: 'var(--forest-deep)' }}>
                Browse by Genre
              </span>
              <span style={{ fontSize: '0.84rem', color: 'var(--text-muted)', fontStyle: 'italic' }}>
                Showing {filteredCommunityPosts.length} {filteredCommunityPosts.length === 1 ? 'recommendation' : 'recommendations'}
              </span>
            </div>

            <div className="community-genre-pill-bar">
              <button
                className={`shelf-subfilter-btn ${communityGenreFilter === 'all' ? 'active' : ''}`}
                onClick={() => setCommunityGenreFilter('all')}
                style={{ whiteSpace: 'nowrap' }}
              >
                All ({communityPosts.length})
              </button>
              {COMMUNITY_GENRES.map((genre) => {
                const count = communityPosts.filter((p) => (p.genre || 'Other') === genre).length
                return (
                  <button
                    key={genre}
                    className={`shelf-subfilter-btn ${communityGenreFilter === genre ? 'active' : ''}`}
                    onClick={() => setCommunityGenreFilter(genre)}
                    style={{ whiteSpace: 'nowrap' }}
                  >
                    {genre} {count > 0 ? `(${count})` : ''}
                  </button>
                )
              })}
            </div>
          </div>

          {/* Community Feed Cards */}
          <div className="community-feed-container">
            {filteredCommunityPosts.length === 0 ? (
              <div style={{
                textAlign: 'center',
                padding: '3.5rem 1.8rem',
                background: 'var(--bg-surface)',
                border: '1.5px dashed var(--border-warm)',
                borderRadius: '24px'
              }}>
                <p style={{ fontFamily: 'var(--font-heading)', fontSize: '1.35rem', color: 'var(--forest-deep)', marginBottom: '0.6rem' }}>
                  No recommendations in "{communityGenreFilter}" yet
                </p>
                <p style={{ fontSize: '0.94rem', color: 'var(--text-muted)', marginBottom: '1.6rem', maxWidth: '480px', margin: '0 auto 1.6rem auto', lineHeight: 1.6 }}>
                  Be the first fellow reader to share a book that moved you in this category!
                </p>
                <button
                  className="btn-search-atelier"
                  onClick={() => {
                    setCommGenre(communityGenreFilter)
                    setShowCommunityForm(true)
                  }}
                  style={{ padding: '0.8rem 2rem', fontSize: '0.92rem' }}
                >
                  Recommend a {communityGenreFilter} Book
                </button>
                {communityPosts.length === 0 && (
                  <button
                    type="button"
                    style={{
                      background: 'transparent',
                      border: '1px solid var(--border-warm)',
                      padding: '0.75rem 1.6rem',
                      borderRadius: '9999px',
                      cursor: 'pointer',
                      fontSize: '0.88rem',
                      color: 'var(--text-muted)',
                      marginLeft: '0.8rem'
                    }}
                    onClick={() => setCommunityPosts(INITIAL_COMMUNITY_POSTS)}
                  >
                    Restore Sample Recommendations
                  </button>
                )}
              </div>
            ) : (
              filteredCommunityPosts.map((post) => {
                const isSaved = savedBooks.some(
                  (b) => b.title && b.title.toLowerCase() === post.book_title.toLowerCase()
                )

                return (
                  <article key={post.id} className="community-post-card">
                    {/* Author Header */}
                    <div className="community-author-row">
                      <div className="community-author-info">
                        <UserAvatar
                          src={getAuthorAvatar(post.author_name, post.avatar)}
                          name={post.author_name || 'Reader'}
                          size={60}
                          className="community-avatar-img"
                        />

                        <div>
                          <div style={{
                            fontSize: '0.76rem',
                            fontWeight: 800,
                            letterSpacing: '0.08em',
                            textTransform: 'uppercase',
                            color: 'var(--text-muted)',
                            marginBottom: '0.22rem',
                            lineHeight: 1
                          }}>
                            Recommended by
                          </div>
                          <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', flexWrap: 'wrap' }}>
                            <span style={{ fontWeight: 800, fontSize: '1.18rem', color: 'var(--text-dark)' }}>
                              {post.author_name || 'Reader'}
                            </span>
                          </div>
                          <div style={{ fontSize: '0.9rem', color: 'var(--text-muted)', marginTop: '0.2rem' }}>
                            {post.author_role || 'Reader'}{post.date ? ` • ${post.date}` : ''}
                          </div>
                        </div>
                      </div>

                      <span className="community-genre-badge">
                        {post.genre || 'Other'}
                      </span>
                    </div>

                    {/* Highlighted 3D Book & Info Showcase */}
                    <div className="community-book-box">
                      <CommunityBookCover
                        cover={post.book_cover}
                        title={post.book_title}
                        author={post.book_author}
                        genre={post.genre}
                      />
                      <div style={{ minWidth: 0 }}>
                        <h3 style={{
                          fontFamily: 'var(--font-heading)',
                          fontSize: '1.75rem',
                          lineHeight: 1.22,
                          color: 'var(--forest-deep)',
                          margin: '0 0 0.45rem 0',
                          letterSpacing: '-0.015em'
                        }}>
                          {post.book_title}
                        </h3>
                        <div style={{ fontSize: '0.98rem', color: 'var(--text-muted)', fontWeight: 400 }}>
                          by {post.book_author}
                        </div>
                      </div>
                    </div>

                    {/* Reader's Thoughts */}
                    <div style={{ marginTop: '1.4rem', marginBottom: '1.4rem', textAlign: 'center', padding: '0.2rem 0.5rem' }}>
                      <div style={{ display: 'flex', justifyContent: 'center', marginBottom: '0.85rem' }}>
                        <span className="quote-badge-pill" style={{ marginBottom: 0, padding: '0.35rem 0.95rem', fontSize: '0.68rem', letterSpacing: '0.12em' }}>
                          A Few Words on This Read
                        </span>
                      </div>
                      <p style={{
                        fontSize: '0.96rem',
                        lineHeight: 1.72,
                        color: 'var(--text-dark)',
                        margin: '0 auto',
                        maxWidth: '100%',
                        textAlign: 'center'
                      }}>
                        {post.why_loved}
                      </p>
                    </div>

                    {/* Favorite Quote */}
                    {post.favorite_quote && (
                      <div style={{ marginTop: '1.5rem', marginBottom: '1.6rem', textAlign: 'center', padding: '0.4rem 0.5rem' }}>
                        <div style={{ display: 'flex', justifyContent: 'center', marginBottom: '1rem' }}>
                          <span className="quote-badge-pill" style={{ marginBottom: 0, padding: '0.35rem 0.95rem', fontSize: '0.68rem', letterSpacing: '0.12em' }}>
                            Favorite Line / Quote
                          </span>
                        </div>
                        <p
                          className="literary-quote-text"
                          style={{
                            fontSize: '1.22rem',
                            lineHeight: 1.68,
                            margin: '0 auto',
                            maxWidth: '100%',
                            textAlign: 'center'
                          }}
                        >
                          “{post.favorite_quote.replace(/^[“"']+|[”"']+$/g, '')}”
                        </p>
                      </div>
                    )}

                    {/* Action Bar */}
                    <div className="community-actions-bar">
                      <button
                        className="community-action-btn"
                        onClick={() => handleToggleComments(post.id)}
                      >
                        <span>💬</span>
                        <span>{post.comments?.length || 0} {post.comments?.length === 1 ? 'Thought' : 'Thoughts'}</span>
                      </button>

                      <button
                        className={`btn-card-action btn-save-shelf ${isSaved ? 'saved' : ''}`}
                        onClick={() => toggleSaveBook({
                          title: post.book_title,
                          authors: post.book_author,
                          genres: 'Community Recommendation',
                          description: post.why_loved,
                          average_rating: 4.5
                        })}
                      >
                        <span style={{ fontSize: '1.05rem', lineHeight: 1 }}>{isSaved ? '★' : '☆'}</span>
                        <span>{isSaved ? 'Saved to Your Shelf' : 'Save to My Shelf'}</span>
                      </button>

                      {canManageCommunityPost(post) && (
                        <button
                          type="button"
                          className="community-action-btn community-delete-card-btn"
                          style={{ color: '#DC2626', marginLeft: 'auto' }}
                          onClick={(e) => {
                            e.stopPropagation()
                            if (window.confirm(`Are you sure you want to delete "${post.book_title}" from the community?`)) {
                              handleDeleteCommunityPost(post.id)
                            }
                          }}
                          title="Delete recommendation"
                        >
                          <span style={{ fontSize: '0.95rem' }}>🗑️</span>
                          <span>Delete</span>
                        </button>
                      )}
                    </div>

                    <BookCardFooter
                      book={{ title: post.book_title, authors: post.book_author }}
                      userRating={userBookRatings[getBookKey({ title: post.book_title })] || 0}
                      onRate={handleRateBook}
                    />

                    {/* Instagram-Style Thoughts / Comments Thread */}
                    {renderThoughtsThread(post, 'comment-input')}
                  </article>
                )
              })
            )}
          </div>
        </main>
      )}

      {/* 8. Multi-Column Luxury Footer */}
      <footer className="footer-atelier">
        <div className="footer-top-grid">
          <div className="footer-brand" style={{ maxWidth: '380px' }}>
            <h4>ShelfKnows</h4>
            <p style={{ fontSize: '0.88rem', lineHeight: 1.75, color: 'rgba(255, 255, 255, 0.75)', margin: 0 }}>
              Tell us what you love or how you feel, and let ShelfKnows uncover the stories meant for you.
            </p>
          </div>

          <div className="footer-col footer-col-center">
            <h5>Explore</h5>
            <ul className="footer-links-list">
              <li><button onClick={() => navigateTo('home')}>Home</button></li>
              <li><button onClick={() => navigateTo('authors')}>Authors</button></li>
              <li><button onClick={() => navigateTo('articles')}>The Reading Room</button></li>
              <li><button onClick={() => navigateTo('about')}>About ShelfKnows</button></li>
            </ul>
          </div>

          <div className="footer-brand" style={{ maxWidth: '380px', justifySelf: 'end' }}>
            <h5 style={{
              fontSize: '0.88rem',
              fontWeight: 800,
              letterSpacing: '0.08em',
              textTransform: 'uppercase',
              color: 'var(--gold-accent)',
              margin: '0 0 1rem 0'
            }}>
              The Community
            </h5>
            <p style={{ fontSize: '0.88rem', lineHeight: 1.75, color: 'rgba(255, 255, 255, 0.75)', margin: 0 }}>
              A shared space where book lovers discover new reads through each other, and chat about the lines that stayed with them.
            </p>
            <div style={{ marginTop: '0.85rem', fontSize: '0.88rem', color: 'rgba(255, 255, 255, 0.75)', display: 'flex', alignItems: 'center', gap: '0.4rem', flexWrap: 'wrap' }}>
              <span>Visit the</span>
              <button
                className="footer-about-link-btn"
                onClick={() => {
                  navigateTo('community')
                  window.scrollTo({ top: 0, behavior: 'smooth' })
                }}
              >
                <span>Community</span>
                <span style={{ fontSize: '0.85rem' }}>→</span>
              </button>
            </div>
          </div>
        </div>

        <div className="footer-bottom-bar">
          <div className="footer-social-icons">
            <a
              href="https://www.linkedin.com/in/simranchaudhary07/"
              target="_blank"
              rel="noopener noreferrer"
              className="footer-social-icon-btn"
              title="Connect on LinkedIn"
              aria-label="LinkedIn"
            >
              <svg width="30" height="30" viewBox="0 0 24 24" fill="currentColor">
                <path d="M19 0h-14c-2.761 0-5 2.239-5 5v14c0 2.761 2.239 5 5 5h14c2.762 0 5-2.239 5-5v-14c0-2.761-2.238-5-5-5zm-11 19h-3v-11h3v11zm-1.5-12.268c-.966 0-1.75-.79-1.75-1.764s.784-1.764 1.75-1.764 1.75.79 1.75 1.764-.783 1.764-1.75 1.764zm13.5 12.268h-3v-5.604c0-3.368-4-3.113-4 0v5.604h-3v-11h3v1.765c1.396-2.586 7-2.777 7 2.476v6.759z" />
              </svg>
            </a>
            <a
              href="https://github.com/its-simran-ch"
              target="_blank"
              rel="noopener noreferrer"
              className="footer-social-icon-btn"
              title="View GitHub Profile"
              aria-label="GitHub"
            >
              <svg width="34" height="34" viewBox="2 2 20 20" fill="currentColor">
                <path fillRule="evenodd" clipRule="evenodd" d="M12 2C6.477 2 2 6.484 2 12.017c0 4.425 2.865 8.18 6.839 9.504.5.092.682-.217.682-.483 0-.237-.008-.868-.013-1.703-2.782.605-3.369-1.343-3.369-1.343-.454-1.158-1.11-1.466-1.11-1.466-.908-.62.069-.608.069-.608 1.003.07 1.53 1.032 1.53 1.032.892 1.53 2.341 1.088 2.91.832.092-.647.35-1.088.636-1.338-2.22-.253-4.555-1.113-4.555-4.951 0-1.093.39-1.988 1.029-2.688-.103-.253-.446-1.272.098-2.65 0 0 .84-.27 2.75 1.026A9.564 9.564 0 0112 6.844c.85.004 1.705.115 2.504.337 1.909-1.296 2.747-1.027 2.747-1.027.546 1.379.202 2.398.1 2.651.64.7 1.028 1.595 1.028 2.688 0 3.848-2.339 4.695-4.566 4.943.359.309.678.92.678 1.855 0 1.338-.012 2.419-.012 2.747 0 .268.18.58.688.482A10.019 10.019 0 0022 12.017C22 6.484 17.522 2 12 2z" />
              </svg>
            </a>
          </div>

          <div className="footer-copyright-text">
            © 2026 ShelfKnows. Where intuition meets the stories you were looking for.
          </div>

          <button
            className="footer-scroll-top-btn"
            onClick={() => window.scrollTo({ top: 0, behavior: 'smooth' })}
            title="Back to Top"
            aria-label="Back to Top"
          >
            ↑
          </button>
        </div>
      </footer>

      {/* --- MODAL 1: Book Detail Modal Popup --- */}
      {selectedBook && (
        <div
          className="modal-backdrop-atelier book-detail-backdrop"
          onClick={(e) => { if (e.target === e.currentTarget) setSelectedBook(null) }}
        >
          <div className="modal-card-atelier">
            <div className="modal-header-atelier">
              <span className="hero-editorial-badge" style={{ margin: 0 }}>
                {selectedBook.published_year ? `Published ${selectedBook.published_year}` : 'Goodreads Edition'}
              </span>
              <button className="modal-close-round" onClick={() => setSelectedBook(null)}>✕</button>
            </div>

            <div style={{ display: 'flex', gap: '2rem', flexWrap: 'wrap' }}>
              <div style={{ width: '180px', height: '260px', borderRadius: '12px', overflow: 'hidden', boxShadow: 'var(--shadow-hover)', background: 'var(--bg-surface-soft)' }}>
                {selectedBook.image_url ? (
                  <img src={selectedBook.image_url} alt="" style={{ width: '100%', height: '100%', objectFit: 'cover' }} />
                ) : (
                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', height: '100%', color: 'var(--text-light)' }}>
                    No Cover
                  </div>
                )}
              </div>

              <div style={{ flex: 1, minWidth: '280px' }}>
                <h2 style={{ fontFamily: 'var(--font-heading)', fontSize: '1.8rem', color: 'var(--forest-deep)', marginBottom: '0.4rem' }}>
                  {selectedBook.title}
                </h2>
                <div style={{ fontSize: '0.95rem', color: 'var(--text-muted)', marginBottom: '1rem' }}>
                  By {selectedBook.authors || 'Unknown Author'}
                </div>

                <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', marginBottom: '1.25rem', fontWeight: 700 }}>
                  <span className="rating-star-gold">★</span>
                  <span>{selectedBook.average_rating ? Number(selectedBook.average_rating).toFixed(2) : '4.0'} / 5.0</span>
                </div>

                <div style={{ background: 'var(--bg-surface-soft)', border: '1px solid var(--border-warm)', borderRadius: '12px', padding: '1rem', marginBottom: '1.25rem', maxHeight: '160px', overflowY: 'auto' }}>
                  <strong style={{ display: 'block', fontSize: '0.8rem', textTransform: 'uppercase', letterSpacing: '0.08em', color: 'var(--forest-deep)', marginBottom: '0.35rem' }}>
                    Plot Synopsis
                  </strong>
                  <p style={{ fontSize: '0.88rem', color: 'var(--text-muted)', lineHeight: 1.6 }}>
                    {selectedBook.description || "Detailed synopsis available in the catalog edition."}
                  </p>
                </div>

                {selectedBook.ai_explanation && (
                  <div className="curator-note-card" style={{ marginBottom: '1.5rem' }}>
                    <div className="curator-note-title">Why This Was Picked For You</div>
                    <div className="curator-note-text">{selectedBook.ai_explanation}</div>
                  </div>
                )}

                <div style={{ display: 'flex', gap: '0.8rem', flexWrap: 'wrap' }}>
                  <button
                    className="btn-search-atelier"
                    style={{ background: isBookSaved(selectedBook) ? 'var(--gold-ribbon)' : 'var(--forest-deep)' }}
                    onClick={() => toggleSaveBook(selectedBook)}
                  >
                    {isBookSaved(selectedBook) ? '★ Saved to Your Shelf' : '☆ Save to My Shelf'}
                  </button>

                  <button
                    className="inspiration-chip-btn"
                    style={{ padding: '0.6rem 1.2rem', fontSize: '0.85rem' }}
                    onClick={() => {
                      const nextQ = `books like ${selectedBook.title}`
                      setQuery(nextQ)
                      setSelectedBook(null)
                      handleSearch(nextQ)
                    }}
                  >
                    Discover More Like This
                  </button>
                </div>

                <BookExternalLinksRow book={selectedBook} />
              </div>
            </div>
          </div>
        </div>
      )}

      {/* --- MODAL 2: My Reading Shelf Modal --- */}
      {showShelfModal && (
        <div
          className="modal-backdrop-atelier"
          onClick={(e) => { if (e.target === e.currentTarget) setShowShelfModal(false) }}
        >
          <div className="modal-card-atelier" style={{ maxWidth: '650px' }}>
            <div className="modal-header-atelier">
              <div>
                <h3 style={{ fontFamily: 'var(--font-heading)', fontSize: '1.6rem', color: 'var(--forest-deep)' }}>
                  My Reading Shelf
                </h3>
                <span style={{ fontSize: '0.8rem', color: 'var(--text-muted)' }}>
                  {savedBooks.length} saved {savedBooks.length === 1 ? 'title' : 'titles'} in your local library
                </span>
              </div>
              <button className="modal-close-round" onClick={() => setShowShelfModal(false)}>✕</button>
            </div>

            {savedBooks.length === 0 ? (
              <div style={{ textAlign: 'center', padding: '3.5rem 1rem' }}>
                <p style={{ fontFamily: 'var(--font-heading)', fontStyle: 'italic', fontSize: '1.2rem', color: 'var(--forest-deep)', marginBottom: '0.4rem' }}>
                  Your shelf is currently empty.
                </p>
                <p style={{ color: 'var(--text-muted)', fontSize: '0.88rem' }}>
                  Click the bookmark ribbon on any book card to save it here for later.
                </p>
              </div>
            ) : (
              <div style={{ display: 'flex', flexDirection: 'column', gap: '0.85rem', maxHeight: '55vh', overflowY: 'auto' }}>
                {savedBooks.map((item, i) => (
                  <div
                    key={i}
                    style={{
                      display: 'flex',
                      justifyContent: 'space-between',
                      alignItems: 'center',
                      background: 'var(--bg-surface-soft)',
                      border: '1px solid var(--border-warm)',
                      borderRadius: '12px',
                      padding: '0.75rem 1rem'
                    }}
                  >
                    <div style={{ display: 'flex', alignItems: 'center', gap: '0.85rem' }}>
                      {item.image_url ? (
                        <img src={item.image_url} alt="" style={{ width: '42px', height: '60px', borderRadius: '6px', objectFit: 'cover' }} />
                      ) : (
                        <div style={{ width: '42px', height: '60px', borderRadius: '6px', background: 'var(--border-warm)', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: '0.7rem' }}>📖</div>
                      )}
                      <div>
                        <div style={{ fontFamily: 'var(--font-heading)', fontWeight: 700, color: 'var(--forest-deep)', fontSize: '1rem' }}>{item.title}</div>
                        <div style={{ fontSize: '0.8rem', color: 'var(--text-muted)' }}>By {item.authors}</div>
                      </div>
                    </div>

                    <button
                      style={{ background: 'transparent', border: 'none', color: '#DC2626', fontSize: '0.8rem', fontWeight: 600, cursor: 'pointer', padding: '0.3rem 0.6rem' }}
                      onClick={() => toggleSaveBook(item)}
                    >
                      Remove
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* --- MODAL 3: Auth Modal (Login / Sign Up / Forgot Password) --- */}
      {showAuthModal && (
        <div
          className="modal-backdrop-atelier"
          onClick={(e) => { if (e.target === e.currentTarget) setShowAuthModal(false) }}
        >
          <div className="modal-card-atelier" style={{ maxWidth: '440px', padding: '2.2rem 2rem' }}>
            <div className="modal-header-atelier" style={{ marginBottom: '1.5rem' }}>
              <div>
                <h3 style={{ fontFamily: 'var(--font-heading)', fontSize: '1.65rem', color: 'var(--forest-deep)', margin: 0 }}>
                  {authMode === 'signin' ? 'Welcome Back' : authMode === 'signup' ? 'Join ShelfKnows' : 'Reset Password'}
                </h3>
                <p style={{ fontSize: '0.85rem', color: 'var(--text-muted)', margin: '0.3rem 0 0 0' }}>
                  {authMode === 'signin'
                    ? 'Sign in to save your shelf, rate books, share articles, and join community discussions.'
                    : authMode === 'signup'
                      ? 'Create a free account to save your shelf, rate books, share articles, and join community discussions.'
                      : 'Enter your registered email address to receive a password reset link.'}
                </p>
              </div>
              <button
                className="modal-close-round"
                onClick={() => {
                  setShowAuthModal(false)
                  setAuthError(null)
                  setAuthSuccessMsg(null)
                }}
              >
                ✕
              </button>
            </div>

            {/* Switch Tabs: Sign In vs Sign Up (hidden in forgot mode) */}
            {authMode !== 'forgot' && (
              <div style={{
                display: 'flex',
                background: 'var(--bg-surface-soft)',
                padding: '0.3rem',
                borderRadius: '9999px',
                marginBottom: '1.6rem',
                border: '1px solid var(--border-warm)'
              }}>
                <button
                  type="button"
                  onClick={() => { setAuthMode('signin'); setAuthError(null); setAuthSuccessMsg(null); }}
                  style={{
                    flex: 1,
                    padding: '0.55rem',
                    border: 'none',
                    borderRadius: '9999px',
                    background: authMode === 'signin' ? 'var(--forest-deep)' : 'transparent',
                    color: authMode === 'signin' ? '#FFFFFF' : 'var(--text-dark)',
                    fontSize: '0.86rem',
                    fontWeight: 700,
                    cursor: 'pointer',
                    transition: 'all 0.2s ease'
                  }}
                >
                  Sign In
                </button>
                <button
                  type="button"
                  onClick={() => { setAuthMode('signup'); setAuthError(null); setAuthSuccessMsg(null); }}
                  style={{
                    flex: 1,
                    padding: '0.55rem',
                    border: 'none',
                    borderRadius: '9999px',
                    background: authMode === 'signup' ? 'var(--forest-deep)' : 'transparent',
                    color: authMode === 'signup' ? '#FFFFFF' : 'var(--text-dark)',
                    fontSize: '0.86rem',
                    fontWeight: 700,
                    cursor: 'pointer',
                    transition: 'all 0.2s ease'
                  }}
                >
                  Create Account
                </button>
              </div>
            )}

            {/* Error & Success Messages */}
            {authError && (
              <div style={{
                background: '#FEF2F2',
                border: '1.2px solid #FCA5A5',
                color: '#991B1B',
                padding: '0.8rem 1rem',
                borderRadius: '12px',
                fontSize: '0.86rem',
                marginBottom: '1.2rem',
                lineHeight: 1.55
              }}>
                <div style={{ fontWeight: 600, display: 'flex', alignItems: 'center', gap: '0.4rem', marginBottom: authMode === 'signup' && (authError.toLowerCase().includes('already registered') || authError.toLowerCase().includes('already exists')) ? '0.45rem' : '0' }}>
                  <span>⚠️</span>
                  <span>{authError}</span>
                </div>
                {authMode === 'signup' && (authError.toLowerCase().includes('already registered') || authError.toLowerCase().includes('already exists')) && (
                  <div style={{ fontSize: '0.82rem', color: 'var(--text-dark)', paddingLeft: '1.5rem', display: 'flex', flexDirection: 'column', gap: '0.35rem', marginTop: '0.35rem' }}>
                    <div>
                      Already registered with this email?{' '}
                      <button
                        type="button"
                        onClick={() => {
                          setAuthMode('signin')
                          setAuthError(null)
                        }}
                        style={{
                          background: 'transparent',
                          border: 'none',
                          color: 'var(--forest-deep)',
                          fontWeight: 800,
                          textDecoration: 'underline',
                          cursor: 'pointer',
                          padding: 0,
                          fontSize: '0.82rem'
                        }}
                      >
                        Sign In here ➔
                      </button>
                    </div>
                    <div>
                      Forgot your password?{' '}
                      <button
                        type="button"
                        onClick={() => {
                          setAuthMode('forgot')
                          setAuthError(null)
                        }}
                        style={{
                          background: 'transparent',
                          border: 'none',
                          color: 'var(--forest-deep)',
                          fontWeight: 800,
                          textDecoration: 'underline',
                          cursor: 'pointer',
                          padding: 0,
                          fontSize: '0.82rem'
                        }}
                      >
                        Reset Password ➔
                      </button>
                    </div>
                  </div>
                )}
              </div>
            )}
            {authSuccessMsg && (
              <div style={{
                background: '#D1FAE5',
                border: '1px solid #6EE7B7',
                color: '#065F46',
                padding: '0.65rem 0.9rem',
                borderRadius: '10px',
                fontSize: '0.84rem',
                marginBottom: '1.2rem',
                lineHeight: 1.5
              }}>
                {authSuccessMsg}
              </div>
            )}

            {/* Form */}
            <form onSubmit={authMode === 'signin' ? handleSignIn : authMode === 'signup' ? handleSignUp : handleForgotPassword} style={{ display: 'flex', flexDirection: 'column', gap: '1.1rem' }}>
              <div>
                <label style={{ display: 'block', fontSize: '0.8rem', fontWeight: 700, color: 'var(--text-dark)', marginBottom: '0.35rem', textTransform: 'uppercase', letterSpacing: '0.04em' }}>
                  Email Address
                </label>
                <input
                  type="email"
                  required
                  placeholder="reader@shelfknows.com"
                  value={authEmail}
                  onChange={(e) => setAuthEmail(e.target.value)}
                  style={{
                    width: '100%',
                    padding: '0.75rem 1rem',
                    borderRadius: '10px',
                    border: '1.2px solid var(--border-warm)',
                    background: 'var(--bg-surface)',
                    fontSize: '0.92rem',
                    fontFamily: 'inherit',
                    boxSizing: 'border-box'
                  }}
                />
                {!authError && authMode === 'signup' && authEmail.trim() && knownEmails.includes(authEmail.trim().toLowerCase()) && (
                  <div style={{
                    marginTop: '0.45rem',
                    padding: '0.55rem 0.85rem',
                    background: '#FEF3C7',
                    border: '1.2px solid #FCD34D',
                    borderRadius: '8px',
                    fontSize: '0.82rem',
                    color: '#92400E',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    gap: '0.6rem',
                    lineHeight: 1.4
                  }}>
                    <span>⚠️ An account with this email already exists!</span>
                    <button
                      type="button"
                      onClick={() => {
                        setAuthMode('signin')
                        setAuthError(null)
                      }}
                      style={{
                        background: 'transparent',
                        border: 'none',
                        color: '#78350F',
                        fontWeight: 800,
                        textDecoration: 'underline',
                        cursor: 'pointer',
                        fontSize: '0.82rem',
                        padding: 0,
                        whiteSpace: 'nowrap'
                      }}
                    >
                      Sign In instead ➔
                    </button>
                  </div>
                )}
              </div>

              {authMode !== 'forgot' && (
                <div>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '0.35rem' }}>
                    <label style={{ fontSize: '0.8rem', fontWeight: 700, color: 'var(--text-dark)', textTransform: 'uppercase', letterSpacing: '0.04em' }}>
                      Password
                    </label>
                    {authMode === 'signin' && (
                      <button
                        type="button"
                        onClick={() => {
                          setAuthMode('forgot')
                          setAuthError(null)
                          setAuthSuccessMsg(null)
                        }}
                        style={{
                          background: 'transparent',
                          border: 'none',
                          color: 'var(--forest-deep)',
                          fontSize: '0.8rem',
                          fontWeight: 700,
                          cursor: 'pointer',
                          padding: 0
                        }}
                      >
                        Forgot password?
                      </button>
                    )}
                  </div>
                  <input
                    type="password"
                    required
                    placeholder="••••••••"
                    value={authPassword}
                    onChange={(e) => setAuthPassword(e.target.value)}
                    style={{
                      width: '100%',
                      padding: '0.75rem 1rem',
                      borderRadius: '10px',
                      border: '1.2px solid var(--border-warm)',
                      background: 'var(--bg-surface)',
                      fontSize: '0.92rem',
                      fontFamily: 'inherit',
                      boxSizing: 'border-box'
                    }}
                  />
                </div>
              )}

              {/* Reader Profile Details (Only on Sign Up) */}
              {authMode === 'signup' && (
                <>
                  <div>
                    <label style={{ display: 'block', fontSize: '0.8rem', fontWeight: 700, color: 'var(--text-dark)', marginBottom: '0.35rem', textTransform: 'uppercase', letterSpacing: '0.04em' }}>
                      Your Name
                    </label>
                    <input
                      type="text"
                      required
                      placeholder="e.g. Simran"
                      value={authFullName}
                      onChange={(e) => setAuthFullName(e.target.value)}
                      style={{
                        width: '100%',
                        padding: '0.75rem 1rem',
                        borderRadius: '10px',
                        border: '1.2px solid var(--border-warm)',
                        background: 'var(--bg-surface)',
                        fontSize: '0.92rem',
                        fontFamily: 'inherit',
                        boxSizing: 'border-box'
                      }}
                    />
                  </div>

                  <div>
                    <label style={{ display: 'block', fontSize: '0.8rem', fontWeight: 700, color: 'var(--text-dark)', marginBottom: '0.35rem', textTransform: 'uppercase', letterSpacing: '0.04em' }}>
                      Reader Bio <span style={{ color: 'var(--text-muted)', fontWeight: 400, textTransform: 'none' }}>(Optional)</span>
                    </label>
                    <input
                      type="text"
                      placeholder="e.g. Your Fellow Reader, or Avid reader exploring quiet mysteries"
                      value={authHeadline}
                      onChange={(e) => setAuthHeadline(e.target.value)}
                      style={{
                        width: '100%',
                        padding: '0.75rem 1rem',
                        borderRadius: '10px',
                        border: '1.2px solid var(--border-warm)',
                        background: 'var(--bg-surface)',
                        fontSize: '0.92rem',
                        fontFamily: 'inherit',
                        boxSizing: 'border-box'
                      }}
                    />
                  </div>
                </>
              )}

              <button
                type="submit"
                disabled={authLoading}
                className="btn-search-atelier"
                style={{
                  width: '100%',
                  padding: '0.8rem',
                  fontSize: '0.92rem',
                  marginTop: '0.4rem',
                  opacity: authLoading ? 0.7 : 1
                }}
              >
                {authLoading ? 'Please wait...' : (authMode === 'signin' ? 'Sign In to ShelfKnows' : authMode === 'signup' ? 'Create My Account' : 'Send Reset Link')}
              </button>
            </form>

            {/* Bottom Switcher Link */}
            <div style={{ textAlign: 'center', marginTop: '1.3rem', fontSize: '0.84rem', color: 'var(--text-muted)' }}>
              {authMode === 'forgot' ? (
                <span>
                  Remember your password?{' '}
                  <button
                    type="button"
                    onClick={() => { setAuthMode('signin'); setAuthError(null); setAuthSuccessMsg(null); }}
                    style={{ background: 'transparent', border: 'none', color: 'var(--forest-deep)', fontWeight: 800, cursor: 'pointer', padding: 0 }}
                  >
                    Sign In here ➔
                  </button>
                </span>
              ) : authMode === 'signin' ? (
                <span>
                  New to ShelfKnows?{' '}
                  <button
                    type="button"
                    onClick={() => { setAuthMode('signup'); setAuthError(null); setAuthSuccessMsg(null); }}
                    style={{ background: 'transparent', border: 'none', color: 'var(--forest-deep)', fontWeight: 800, cursor: 'pointer', padding: 0 }}
                  >
                    Create a free account
                  </button>
                </span>
              ) : (
                <span>
                  Already have an account?{' '}
                  <button
                    type="button"
                    onClick={() => { setAuthMode('signin'); setAuthError(null); setAuthSuccessMsg(null); }}
                    style={{ background: 'transparent', border: 'none', color: 'var(--forest-deep)', fontWeight: 800, cursor: 'pointer', padding: 0 }}
                  >
                    Sign In here
                  </button>
                </span>
              )}
            </div>
          </div>
        </div>
      )}

      {/* --- MODAL: Update / Reset New Password --- */}
      {showResetPasswordModal && (
        <div
          className="modal-backdrop-atelier"
          onClick={(e) => {
            if (e.target === e.currentTarget && !resetPasswordSuccess) {
              setShowResetPasswordModal(false)
              setChangePasswordView('change')
              setResetLinkSentMsg(null)
              setResetPasswordError(null)
            }
          }}
        >
          <div
            className="modal-card-atelier"
            style={{ maxWidth: '440px', padding: '2.2rem 2rem' }}
          >
            <div className="modal-header-atelier" style={{ marginBottom: (isRecoveryFlow || (changePasswordView === 'forgot' && !resetLinkSentMsg)) ? '1.4rem' : '1.3rem' }}>
              <div>
                <h3 style={{ fontFamily: 'var(--font-heading)', fontSize: '1.65rem', color: 'var(--forest-deep)', margin: 0 }}>
                  {isRecoveryFlow
                    ? 'Set a New Password'
                    : changePasswordView === 'forgot'
                      ? 'Reset Password'
                      : 'Change Password'}
                </h3>
                {isRecoveryFlow && (
                  <p style={{ fontSize: '0.85rem', color: 'var(--text-muted)', margin: '0.3rem 0 0 0' }}>
                    Please enter a new secure password for your ShelfKnows account.
                  </p>
                )}
                {!isRecoveryFlow && changePasswordView === 'forgot' && !resetLinkSentMsg && (
                  <p style={{ fontSize: '0.85rem', color: 'var(--text-muted)', margin: '0.3rem 0 0 0' }}>
                    Enter your registered email and we'll send you a link to reset your password.
                  </p>
                )}
              </div>
              {!resetPasswordSuccess && (
                <button
                  className="modal-close-round"
                  onClick={() => {
                    setShowResetPasswordModal(false)
                    setChangePasswordView('change')
                    setResetLinkSentMsg(null)
                    setResetPasswordError(null)
                  }}
                >
                  ✕
                </button>
              )}
            </div>

            {/* Error Message */}
            {resetPasswordError && (
              <div style={{
                background: '#FEF2F2',
                border: '1.2px solid #FCA5A5',
                color: '#991B1B',
                padding: '0.75rem 1rem',
                borderRadius: '10px',
                fontSize: '0.86rem',
                lineHeight: 1.45,
                marginBottom: '1.2rem'
              }}>
                ⚠️ {resetPasswordError}
              </div>
            )}

            {/* VIEW 1: FORGOT PASSWORD (EMAIL INPUT & SEND LINK) */}
            {!isRecoveryFlow && changePasswordView === 'forgot' ? (
              resetLinkSentMsg ? (
                <div>
                  <div style={{
                    background: '#D1FAE5',
                    border: '1px solid #6EE7B7',
                    color: '#065F46',
                    padding: '1.2rem 1.1rem',
                    borderRadius: '12px',
                    fontSize: '0.9rem',
                    textAlign: 'center',
                    lineHeight: 1.55
                  }}>
                    <div style={{ fontSize: '1.6rem', marginBottom: '0.3rem' }}>✉️</div>
                    <b style={{ fontSize: '1rem' }}>Password reset link sent!</b>
                    <p style={{ margin: '0.45rem 0 0 0', fontSize: '0.85rem', color: '#047857', wordBreak: 'break-word' }}>
                      {resetLinkSentMsg}
                    </p>
                  </div>
                  <div style={{ textAlign: 'center', marginTop: '1.3rem' }}>
                    <button
                      type="button"
                      onClick={() => {
                        setChangePasswordView('change')
                        setResetLinkSentMsg(null)
                        setResetPasswordError(null)
                      }}
                      style={{
                        background: 'transparent',
                        border: 'none',
                        color: 'var(--forest-deep)',
                        fontSize: '0.86rem',
                        fontWeight: 700,
                        cursor: 'pointer'
                      }}
                    >
                      ← Back to Change Password
                    </button>
                  </div>
                </div>
              ) : (
                <form onSubmit={handleSendResetEmailFromModal} style={{ display: 'flex', flexDirection: 'column', gap: '1.1rem' }}>
                  <div>
                    <label style={{ display: 'block', fontSize: '0.8rem', fontWeight: 700, color: 'var(--text-dark)', marginBottom: '0.35rem', textTransform: 'uppercase', letterSpacing: '0.04em' }}>
                      Email Address
                    </label>
                    <input
                      type="email"
                      required
                      placeholder="your.email@example.com"
                      value={resetEmailInput}
                      onChange={(e) => setResetEmailInput(e.target.value)}
                      style={{
                        width: '100%',
                        padding: '0.75rem 1rem',
                        borderRadius: '10px',
                        border: '1.2px solid var(--border-warm)',
                        background: 'var(--bg-surface)',
                        fontSize: '0.92rem',
                        fontFamily: 'inherit',
                        boxSizing: 'border-box'
                      }}
                    />
                  </div>

                  <button
                    type="submit"
                    disabled={resetPasswordLoading}
                    className="btn-search-atelier"
                    style={{
                      width: '100%',
                      padding: '0.8rem',
                      fontSize: '0.92rem',
                      marginTop: '0.4rem',
                      opacity: resetPasswordLoading ? 0.7 : 1
                    }}
                  >
                    {resetPasswordLoading ? 'Sending link...' : 'Send Reset Link'}
                  </button>

                  <div style={{ textAlign: 'center', marginTop: '0.4rem' }}>
                    <button
                      type="button"
                      onClick={() => {
                        setChangePasswordView('change')
                        setResetPasswordError(null)
                      }}
                      style={{
                        background: 'transparent',
                        border: 'none',
                        color: 'var(--forest-deep)',
                        fontSize: '0.85rem',
                        fontWeight: 700,
                        cursor: 'pointer'
                      }}
                    >
                      ← Back to Change Password
                    </button>
                  </div>
                </form>
              )
            ) : (
              /* VIEW 2: STANDARD CHANGE PASSWORD / SET NEW PASSWORD */
              resetPasswordSuccess ? (
                <div style={{
                  background: '#D1FAE5',
                  border: '1px solid #6EE7B7',
                  color: '#065F46',
                  padding: '1.1rem',
                  borderRadius: '12px',
                  fontSize: '0.9rem',
                  textAlign: 'center',
                  lineHeight: 1.55
                }}>
                  <div style={{ fontSize: '1.5rem', marginBottom: '0.3rem' }}>✓</div>
                  <b>Password updated successfully!</b>
                  <p style={{ margin: '0.4rem 0 0 0', fontSize: '0.82rem', color: '#047857' }}>
                    You are now securely signed in with your new password.
                  </p>
                </div>
              ) : (
                <form onSubmit={handleUpdatePassword} style={{ display: 'flex', flexDirection: 'column', gap: '1.1rem' }}>
                  {!isRecoveryFlow && (
                    <div>
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '0.35rem' }}>
                        <label style={{ display: 'block', fontSize: '0.8rem', fontWeight: 700, color: 'var(--text-dark)', textTransform: 'uppercase', letterSpacing: '0.04em' }}>
                          Current Password
                        </label>
                        <button
                          type="button"
                          onClick={() => {
                            setChangePasswordView('forgot')
                            setResetEmailInput(user?.email || '')
                            setResetPasswordError(null)
                            setResetLinkSentMsg(null)
                          }}
                          disabled={resetPasswordLoading}
                          style={{
                            background: 'transparent',
                            border: 'none',
                            padding: 0,
                            color: 'var(--forest-deep)',
                            fontSize: '0.78rem',
                            fontWeight: 600,
                            cursor: 'pointer',
                            textDecoration: 'underline'
                          }}
                        >
                          Forgot password?
                        </button>
                      </div>
                      <input
                        type="password"
                        required
                        placeholder="Enter your current password"
                        value={currentPassword}
                        onChange={(e) => setCurrentPassword(e.target.value)}
                        style={{
                          width: '100%',
                          padding: '0.75rem 1rem',
                          borderRadius: '10px',
                          border: '1.2px solid var(--border-warm)',
                          background: 'var(--bg-surface)',
                          fontSize: '0.92rem',
                          fontFamily: 'inherit',
                          boxSizing: 'border-box'
                        }}
                      />
                    </div>
                  )}

                  <div>
                    <label style={{ display: 'block', fontSize: '0.8rem', fontWeight: 700, color: 'var(--text-dark)', marginBottom: '0.35rem', textTransform: 'uppercase', letterSpacing: '0.04em' }}>
                      New Password
                    </label>
                    <input
                      type="password"
                      required
                      minLength={6}
                      placeholder="At least 6 characters"
                      value={newPassword}
                      onChange={(e) => setNewPassword(e.target.value)}
                      style={{
                        width: '100%',
                        padding: '0.75rem 1rem',
                        borderRadius: '10px',
                        border: '1.2px solid var(--border-warm)',
                        background: 'var(--bg-surface)',
                        fontSize: '0.92rem',
                        fontFamily: 'inherit',
                        boxSizing: 'border-box'
                      }}
                    />
                  </div>

                  <div>
                    <label style={{ display: 'block', fontSize: '0.8rem', fontWeight: 700, color: 'var(--text-dark)', marginBottom: '0.35rem', textTransform: 'uppercase', letterSpacing: '0.04em' }}>
                      Confirm New Password
                    </label>
                    <input
                      type="password"
                      required
                      minLength={6}
                      placeholder="Re-enter your new password"
                      value={confirmPassword}
                      onChange={(e) => setConfirmPassword(e.target.value)}
                      style={{
                        width: '100%',
                        padding: '0.75rem 1rem',
                        borderRadius: '10px',
                        border: '1.2px solid var(--border-warm)',
                        background: 'var(--bg-surface)',
                        fontSize: '0.92rem',
                        fontFamily: 'inherit',
                        boxSizing: 'border-box'
                      }}
                    />
                  </div>

                  <button
                    type="submit"
                    disabled={resetPasswordLoading}
                    className="btn-search-atelier"
                    style={{
                      width: '100%',
                      padding: '0.8rem',
                      fontSize: '0.92rem',
                      marginTop: '0.4rem',
                      opacity: resetPasswordLoading ? 0.7 : 1
                    }}
                  >
                    {resetPasswordLoading ? 'Updating password...' : 'Update Password'}
                  </button>
                </form>
              )
            )}
          </div>
        </div>
      )}

      {/* --- MODAL: Edit Reader Profile --- */}
      {showEditProfileModal && (
        <div
          className="modal-backdrop-atelier"
          onClick={(e) => { if (e.target === e.currentTarget) setShowEditProfileModal(false) }}
        >
          <div className="modal-card-atelier" style={{ maxWidth: '480px', padding: '2.2rem 2rem' }}>
            <div className="modal-header-atelier" style={{ marginBottom: '1.4rem' }}>
              <div>
                <h3 style={{ fontFamily: 'var(--font-heading)', fontSize: '1.65rem', color: 'var(--forest-deep)', margin: 0 }}>
                  Edit Profile
                </h3>
                <p style={{ fontSize: '0.85rem', color: 'var(--text-muted)', margin: '0.3rem 0 0 0' }}>
                  Define how you appear to fellow readers across ShelfKnows.
                </p>
              </div>
              <button
                className="modal-close-round"
                onClick={() => setShowEditProfileModal(false)}
              >
                ✕
              </button>
            </div>

            <form onSubmit={handleSaveProfile} style={{ display: 'flex', flexDirection: 'column', gap: '1.2rem' }}>
              {/* Profile Picture Upload */}
              <div>
                <label style={{ display: 'block', fontSize: '0.8rem', fontWeight: 700, color: 'var(--text-dark)', marginBottom: '0.45rem', textTransform: 'uppercase', letterSpacing: '0.04em' }}>
                  Profile Picture
                </label>
                <div style={{
                  position: 'relative',
                  display: 'flex',
                  flexDirection: 'column',
                  alignItems: 'center',
                  gap: '0.65rem',
                  background: 'var(--bg-surface-soft)',
                  padding: '1.15rem 1.2rem',
                  borderRadius: '14px',
                  border: '1px solid var(--border-warm)',
                  textAlign: 'center'
                }}>
                  <input
                    type="file"
                    id="reader-photo-upload"
                    accept="image/*"
                    style={{ display: 'none' }}
                    onChange={(e) => {
                      const file = e.target.files?.[0]
                      e.target.value = ''
                      if (!file) return
                      if (file.size > 10 * 1024 * 1024) {
                        alert('Please select an image smaller than 10MB.')
                        return
                      }
                      const reader = new FileReader()
                      reader.onload = () => {
                        const dataUrl = reader.result
                        const img = new Image()
                        img.onload = () => {
                          setCropImgSize({ w: img.width || 1, h: img.height || 1 })
                          setCropZoom(1.15)
                          setCropOffset({ x: 0, y: 0 })
                          setCropRawSrc(dataUrl)
                          setShowEditPicMenu(false)
                        }
                        img.src = dataUrl
                      }
                      reader.readAsDataURL(file)
                    }}
                  />

                  {cropRawSrc ? (() => {
                    const { dispW, dispH } = getCropMetrics(cropImgSize, cropZoom)
                    return (
                      <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '0.85rem', width: '100%' }}>
                        <div style={{ fontSize: '0.78rem', fontWeight: 700, color: 'var(--forest-deep)' }}>
                          Drag to position &amp; use slider to zoom
                        </div>
                        <div
                          onPointerDown={(e) => {
                            e.currentTarget.setPointerCapture(e.pointerId)
                            cropDragRef.current = {
                              active: true,
                              startX: e.clientX,
                              startY: e.clientY,
                              origX: cropOffset.x,
                              origY: cropOffset.y
                            }
                          }}
                          onPointerMove={(e) => {
                            if (!cropDragRef.current.active) return
                            const dx = e.clientX - cropDragRef.current.startX
                            const dy = e.clientY - cropDragRef.current.startY
                            setCropOffset(
                              clampCropOffset(
                                cropDragRef.current.origX + dx,
                                cropDragRef.current.origY + dy,
                                cropImgSize,
                                cropZoom
                              )
                            )
                          }}
                          onPointerUp={() => { cropDragRef.current.active = false }}
                          onPointerCancel={() => { cropDragRef.current.active = false }}
                          style={{
                            width: `${CROP_VIEW_SIZE}px`,
                            height: `${CROP_VIEW_SIZE}px`,
                            borderRadius: '50%',
                            overflow: 'hidden',
                            position: 'relative',
                            border: '2.5px solid var(--forest-deep)',
                            boxShadow: '0 8px 24px rgba(18, 18, 18, 0.16)',
                            touchAction: 'none',
                            cursor: 'grab',
                            background: '#121212'
                          }}
                        >
                          <img
                            src={cropRawSrc}
                            alt="Adjust crop"
                            draggable={false}
                            style={{
                              position: 'absolute',
                              left: '50%',
                              top: '50%',
                              width: `${dispW}px`,
                              height: `${dispH}px`,
                              maxWidth: 'none',
                              maxHeight: 'none',
                              transform: `translate(-50%, -50%) translate(${cropOffset.x}px, ${cropOffset.y}px)`,
                              pointerEvents: 'none',
                              userSelect: 'none'
                            }}
                          />
                        </div>

                        <div style={{ display: 'flex', alignItems: 'center', gap: '0.65rem', width: '100%', maxWidth: '240px' }}>
                          <span style={{ fontSize: '0.75rem', fontWeight: 700, color: 'var(--text-muted)' }}>Zoom</span>
                          <input
                            type="range"
                            min="1"
                            max="3"
                            step="0.02"
                            value={cropZoom}
                            onChange={(e) => {
                              const nextZoom = parseFloat(e.target.value)
                              setCropZoom(nextZoom)
                              setCropOffset((prev) => clampCropOffset(prev.x, prev.y, cropImgSize, nextZoom))
                            }}
                            style={{ flex: 1, accentColor: 'var(--forest-deep)', cursor: 'pointer' }}
                          />
                        </div>

                        <div style={{ display: 'flex', gap: '0.65rem', justifyContent: 'center' }}>
                          <button
                            type="button"
                            onClick={() => {
                              setCropRawSrc(null)
                              setCropZoom(1)
                              setCropOffset({ x: 0, y: 0 })
                            }}
                            style={{
                              padding: '0.45rem 1rem',
                              borderRadius: '9999px',
                              border: '1px solid var(--border-warm)',
                              background: '#FFFFFF',
                              color: 'var(--text-dark)',
                              fontSize: '0.82rem',
                              fontWeight: 600,
                              cursor: 'pointer'
                            }}
                          >
                            Cancel
                          </button>
                          <button
                            type="button"
                            onClick={handleApplyCroppedPhoto}
                            style={{
                              padding: '0.45rem 1.2rem',
                              borderRadius: '9999px',
                              border: 'none',
                              background: 'var(--forest-deep)',
                              color: '#FFFFFF',
                              fontSize: '0.82rem',
                              fontWeight: 700,
                              cursor: 'pointer'
                            }}
                          >
                            Apply
                          </button>
                        </div>
                      </div>
                    )
                  })() : (
                    <>
                      <UserAvatar
                        src={editPhoto}
                        name={editName || profile?.full_name || user?.user_metadata?.full_name || 'Reader'}
                        size={76}
                        style={{ border: '2px solid #FFFFFF', boxShadow: 'var(--shadow-sm)' }}
                      />

                      <button
                        type="button"
                        onClick={() => setShowEditPicMenu((prev) => !prev)}
                        style={{
                          background: 'transparent',
                          border: 'none',
                          padding: '0.2rem 0.5rem',
                          color: 'var(--forest-deep)',
                          fontSize: '0.88rem',
                          fontWeight: 700,
                          cursor: 'pointer',
                          textDecoration: 'underline',
                          textUnderlineOffset: '3px'
                        }}
                      >
                        Edit picture
                      </button>

                      {showEditPicMenu && (
                        <div style={{
                          width: '100%',
                          maxWidth: '260px',
                          background: '#FFFFFF',
                          border: '1px solid var(--border-warm)',
                          borderRadius: '12px',
                          boxShadow: '0 10px 26px rgba(18, 18, 18, 0.12)',
                          overflow: 'hidden',
                          display: 'flex',
                          flexDirection: 'column',
                          textAlign: 'left'
                        }}>
                          <label
                            htmlFor="reader-photo-upload"
                            onClick={() => setTimeout(() => setShowEditPicMenu(false), 150)}
                            style={{
                              display: 'flex',
                              alignItems: 'center',
                              gap: '0.65rem',
                              padding: '0.78rem 1rem',
                              fontSize: '0.86rem',
                              fontWeight: 600,
                              color: 'var(--text-dark)',
                              cursor: 'pointer',
                              borderBottom: editPhoto ? '1px solid var(--border-warm)' : 'none'
                            }}
                          >
                            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" style={{ flexShrink: 0 }}>
                              <rect x="3" y="3" width="18" height="18" rx="2" ry="2" />
                              <circle cx="8.5" cy="8.5" r="1.5" />
                              <polyline points="21 15 16 10 5 21" />
                            </svg>
                            <span>Choose from library</span>
                          </label>

                          {editPhoto && (
                            <button
                              type="button"
                              onClick={() => {
                                setEditPhoto(null)
                                setShowEditPicMenu(false)
                              }}
                              style={{
                                display: 'flex',
                                alignItems: 'center',
                                gap: '0.65rem',
                                padding: '0.78rem 1rem',
                                background: 'transparent',
                                border: 'none',
                                fontSize: '0.86rem',
                                fontWeight: 600,
                                color: '#DC2626',
                                cursor: 'pointer',
                                textAlign: 'left',
                                width: '100%'
                              }}
                            >
                              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" style={{ flexShrink: 0 }}>
                                <polyline points="3 6 5 6 21 6" />
                                <path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2" />
                              </svg>
                              <span>Remove current picture</span>
                            </button>
                          )}
                        </div>
                      )}

                      <span style={{ fontSize: '0.76rem', color: 'var(--text-muted)', lineHeight: 1.45 }}>
                        Your profile picture is visible to everyone on ShelfKnows.
                      </span>
                    </>
                  )}
                </div>
              </div>

              {/* Full Name */}
              <div>
                <label style={{ display: 'block', fontSize: '0.8rem', fontWeight: 700, color: 'var(--text-dark)', marginBottom: '0.35rem', textTransform: 'uppercase', letterSpacing: '0.04em' }}>
                  Your Name
                </label>
                <input
                  type="text"
                  required
                  value={editName}
                  onChange={(e) => setEditName(e.target.value)}
                  placeholder="e.g. Simran Chaudhary"
                  style={{
                    width: '100%',
                    padding: '0.75rem 1rem',
                    borderRadius: '10px',
                    border: '1.2px solid var(--border-warm)',
                    background: 'var(--bg-surface)',
                    fontSize: '0.92rem',
                    fontFamily: 'inherit',
                    boxSizing: 'border-box'
                  }}
                />
              </div>

              {/* Email Address */}
              <div>
                <label style={{ display: 'block', fontSize: '0.8rem', fontWeight: 700, color: 'var(--text-dark)', marginBottom: '0.35rem', textTransform: 'uppercase', letterSpacing: '0.04em' }}>
                  Email Address
                </label>
                <input
                  type="email"
                  required
                  value={editEmail}
                  onChange={(e) => setEditEmail(e.target.value)}
                  placeholder="e.g. reader@shelfknows.com"
                  style={{
                    width: '100%',
                    padding: '0.75rem 1rem',
                    borderRadius: '10px',
                    border: '1.2px solid var(--border-warm)',
                    background: 'var(--bg-surface)',
                    fontSize: '0.92rem',
                    fontFamily: 'inherit',
                    boxSizing: 'border-box'
                  }}
                />
              </div>

              {/* Reader Bio */}
              <div>
                <label style={{ display: 'block', fontSize: '0.8rem', fontWeight: 700, color: 'var(--text-dark)', marginBottom: '0.35rem', textTransform: 'uppercase', letterSpacing: '0.04em' }}>
                  Reader Bio <span style={{ color: 'var(--text-muted)', fontWeight: 400, textTransform: 'none' }}>(Optional)</span>
                </label>
                <input
                  type="text"
                  value={editHeadline}
                  onChange={(e) => setEditHeadline(e.target.value)}
                  placeholder="e.g. Your Fellow Reader, or Avid reader exploring quiet mysteries"
                  style={{
                    width: '100%',
                    padding: '0.75rem 1rem',
                    borderRadius: '10px',
                    border: '1.2px solid var(--border-warm)',
                    background: 'var(--bg-surface)',
                    fontSize: '0.92rem',
                    fontFamily: 'inherit',
                    boxSizing: 'border-box'
                  }}
                />
              </div>

              {/* Action Buttons */}
              <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '0.75rem', marginTop: '0.4rem' }}>
                <button
                  type="button"
                  onClick={() => setShowEditProfileModal(false)}
                  style={{
                    background: 'transparent',
                    border: '1px solid var(--border-warm)',
                    color: 'var(--text-dark)',
                    padding: '0.55rem 1.2rem',
                    borderRadius: '9999px',
                    fontSize: '0.84rem',
                    fontWeight: 600,
                    cursor: 'pointer'
                  }}
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={editLoading}
                  className="btn-search-atelier"
                  style={{
                    padding: '0.55rem 1.5rem',
                    fontSize: '0.84rem',
                    borderRadius: '9999px',
                    opacity: editLoading ? 0.7 : 1
                  }}
                >
                  {editLoading ? 'Saving...' : 'Save Changes'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* --- MODAL 4: Reader Profile Modal --- */}
      {showProfileModal && (
        <div
          className="modal-backdrop-atelier"
          onClick={(e) => { if (e.target === e.currentTarget) setShowProfileModal(false) }}
        >
          <div className="modal-card-atelier" style={{ maxWidth: '520px', padding: '2.2rem 2rem' }}>
            <div className="modal-header-atelier" style={{ marginBottom: '1.4rem' }}>
              <div>
                <h3 style={{ fontFamily: 'var(--font-heading)', fontSize: '1.65rem', color: 'var(--forest-deep)', margin: 0 }}>
                  Reader Profile
                </h3>
                <p style={{ fontSize: '0.85rem', color: 'var(--text-muted)', margin: '0.3rem 0 0 0' }}>
                  Your personal reading identity and tastes on ShelfKnows.
                </p>
              </div>
              <button
                className="modal-close-round"
                onClick={() => setShowProfileModal(false)}
              >
                ✕
              </button>
            </div>

            {/* Profile Avatar & Info Card */}
            <div style={{
              display: 'flex',
              alignItems: 'center',
              gap: '1.2rem',
              background: 'var(--bg-surface-soft)',
              padding: '1.2rem 1.4rem',
              borderRadius: '16px',
              border: '1px solid var(--border-warm)',
              marginBottom: '1.5rem'
            }}>
              <UserAvatar
                src={userPhoto}
                name={profile?.full_name || user?.user_metadata?.full_name || 'Reader'}
                size={68}
              />
              <div style={{ flex: 1, minWidth: 0 }}>
                <div style={{ fontFamily: 'var(--font-heading)', fontSize: '1.3rem', fontWeight: 800, color: 'var(--forest-deep)' }}>
                  {profile?.full_name || user?.user_metadata?.full_name || 'Reader'}
                </div>
                <div style={{ fontSize: '0.84rem', color: 'var(--text-muted)', textOverflow: 'ellipsis', overflow: 'hidden', whiteSpace: 'nowrap' }}>
                  {user?.email}
                </div>
                <div style={{ fontSize: '0.74rem', color: 'var(--forest-deep)', fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.06em', marginTop: '0.3rem' }}>
                  Reader since November 2026
                </div>
              </div>
            </div>

            {/* Profile Photo Quick Action */}
            <div style={{ marginBottom: '1.4rem', display: 'flex', alignItems: 'center', justifyContent: 'space-between', background: 'var(--bg-surface)', padding: '0.75rem 1rem', borderRadius: '12px', border: '1px solid var(--border-warm)' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '0.65rem' }}>
                <span style={{ fontSize: '1.2rem' }}>📷</span>
                <div>
                  <div style={{ fontSize: '0.84rem', fontWeight: 700, color: 'var(--forest-deep)' }}>Profile Picture</div>
                  <div style={{ fontSize: '0.74rem', color: 'var(--text-muted)' }}>{userPhoto ? 'Custom photo uploaded' : 'Initial letter avatar active'}</div>
                </div>
              </div>
              <button
                type="button"
                onClick={() => {
                  setShowProfileModal(false)
                  setEditName(profile?.full_name || user?.user_metadata?.full_name || '')
                  setEditEmail(user?.email || profile?.email || 'simranch0799@gmail.com')
                  setEditPhoto(userPhoto || null)
                  setEditHeadline(profile?.headline || user?.user_metadata?.headline || profile?.bio || '')
                  setShowEditProfileModal(true)
                }}
                style={{
                  padding: '0.45rem 0.85rem',
                  borderRadius: '9999px',
                  border: '1.2px solid var(--forest-deep)',
                  background: 'transparent',
                  color: 'var(--forest-deep)',
                  fontSize: '0.8rem',
                  fontWeight: 700,
                  cursor: 'pointer'
                }}
              >
                Change Photo
              </button>
            </div>

            {/* Reader Bio */}
            <div style={{ marginBottom: '1.5rem' }}>
              <div style={{ fontSize: '0.75rem', fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.08em', color: 'var(--text-muted)', marginBottom: '0.4rem' }}>
                Reader Reflection & Bio
              </div>
              <div style={{
                background: 'var(--bg-surface)',
                border: '1px solid var(--border-warm)',
                borderRadius: '12px',
                padding: '0.85rem 1rem',
                fontSize: '0.9rem',
                fontStyle: 'italic',
                color: 'var(--text-dark)',
                lineHeight: 1.6
              }}>
                "{profile?.bio || 'A curious reader exploring quiet mysteries, thoughtful stories, and the secret psychology of books.'}"
              </div>
            </div>

            {/* 2026 Reading Goal Challenge */}
            <div style={{
              background: 'var(--bg-surface-soft)',
              border: '1px solid var(--border-warm)',
              borderRadius: '14px',
              padding: '1.1rem 1.25rem',
              marginBottom: '1.5rem'
            }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '0.6rem' }}>
                <span style={{ fontSize: '0.82rem', fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.06em', color: 'var(--forest-deep)' }}>
                  2026 Reading Challenge
                </span>
                <span style={{ fontSize: '0.84rem', fontWeight: 700, color: 'var(--text-dark)' }}>
                  {savedBooks.length} / {profile?.reading_goal || 12} Books Saved
                </span>
              </div>
              {/* Progress Bar */}
              <div style={{ width: '100%', height: '8px', background: 'var(--border-warm)', borderRadius: '9999px', overflow: 'hidden' }}>
                <div style={{
                  width: `${Math.min(100, Math.round((savedBooks.length / (profile?.reading_goal || 12)) * 100))}%`,
                  height: '100%',
                  background: 'var(--forest-deep)',
                  borderRadius: '9999px',
                  transition: 'width 0.4s ease'
                }} />
              </div>
              <div style={{ fontSize: '0.76rem', color: 'var(--text-muted)', marginTop: '0.5rem' }}>
                {savedBooks.length === 0
                  ? 'Start adding books to your reading shelf to track your progress.'
                  : `${Math.min(100, Math.round((savedBooks.length / (profile?.reading_goal || 12)) * 100))}% of your annual reading goal reached.`}
              </div>
            </div>

            {/* Reader Tastes */}
            <div style={{ marginBottom: '1.8rem' }}>
              <div style={{ fontSize: '0.75rem', fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.08em', color: 'var(--text-muted)', marginBottom: '0.5rem' }}>
                Curated Tastes & Interests
              </div>
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.5rem' }}>
                {['Fiction', 'Psychology & Non-Fiction', 'Mystery & Crime', 'Thought-Provoking'].map((theme, idx) => (
                  <span
                    key={idx}
                    style={{
                      background: 'var(--bg-surface)',
                      border: '1px solid var(--border-warm)',
                      color: 'var(--forest-deep)',
                      fontSize: '0.8rem',
                      fontWeight: 600,
                      padding: '0.35rem 0.75rem',
                      borderRadius: '9999px'
                    }}
                  >
                    {theme}
                  </span>
                ))}
              </div>
            </div>

            {/* Bottom Actions */}
            <div style={{ display: 'flex', gap: '0.85rem' }}>
              <button
                type="button"
                className="btn-search-atelier"
                style={{ flex: 1, padding: '0.75rem', fontSize: '0.88rem' }}
                onClick={() => {
                  setShowProfileModal(false)
                  setShowShelfModal(true)
                }}
              >
                Open My Reading Shelf ({savedBooks.length})
              </button>
              <button
                type="button"
                onClick={() => {
                  setShowProfileModal(false)
                  handleSignOut()
                }}
                style={{
                  padding: '0.75rem 1.2rem',
                  borderRadius: '9999px',
                  border: '1.2px solid #FCA5A5',
                  background: '#FEF2F2',
                  color: '#991B1B',
                  fontSize: '0.86rem',
                  fontWeight: 600,
                  cursor: 'pointer',
                  transition: 'background 0.2s ease'
                }}
              >
                Sign Out
              </button>
            </div>
          </div>
        </div>
      )}

      {/* --- MODAL 5: Community Post Likes Modal --- */}
      {showLikesModal && (
        <div
          className="modal-backdrop-atelier"
          style={{ zIndex: 9999 }}
          onClick={(e) => { if (e.target === e.currentTarget) setShowLikesModal(null) }}
        >
          <div
            className="modal-card-atelier"
            style={{ maxWidth: '440px', padding: 0, overflow: 'hidden' }}
          >
            {/* Modal Header */}
            <div style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              padding: '1.2rem 1.4rem',
              borderBottom: '1px solid var(--border-warm)'
            }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '0.55rem' }}>
                <span style={{ fontSize: '1.2rem' }}>❤️</span>
                <h3 style={{
                  margin: 0,
                  fontFamily: 'var(--font-heading)',
                  fontSize: '1.25rem',
                  color: 'var(--forest-deep)',
                  fontWeight: 700
                }}>
                  Likes ({showLikesModal.liked_by?.length || showLikesModal.likes || 0})
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setShowLikesModal(null)}
                style={{
                  background: 'none',
                  border: 'none',
                  fontSize: '1.25rem',
                  cursor: 'pointer',
                  color: 'var(--text-muted)',
                  lineHeight: 1,
                  padding: '0.2rem'
                }}
                title="Close"
              >
                ✕
              </button>
            </div>

            {/* Context Subtitle */}
            <div style={{
              padding: '0.65rem 1.4rem',
              background: 'rgba(197, 160, 89, 0.08)',
              fontSize: '0.82rem',
              color: 'var(--forest-deep)',
              borderBottom: '1px solid var(--border-warm)'
            }}>
              Readers who loved <strong>"{showLikesModal.book_title}"</strong>
            </div>

            {/* Scrollable Reader List */}
            <div style={{
              padding: '0.8rem 1.4rem 1.4rem 1.4rem',
              maxHeight: '380px',
              overflowY: 'auto',
              display: 'flex',
              flexDirection: 'column',
              gap: '0.85rem'
            }}>
              {showLikesModal.liked_by && showLikesModal.liked_by.length > 0 ? (
                showLikesModal.liked_by.map((liker, idx) => (
                  <div
                    key={idx}
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between'
                    }}
                  >
                    <div style={{ display: 'flex', alignItems: 'center', gap: '0.85rem' }}>
                      <UserAvatar
                        src={getAuthorAvatar(liker.name, liker.avatar)}
                        name={liker.name || 'Reader'}
                        size={38}
                      />
                      <div>
                        <div style={{ fontWeight: 700, fontSize: '0.94rem', color: 'var(--forest-deep)' }}>
                          {liker.name}
                        </div>
                        <div style={{ fontSize: '0.76rem', color: 'var(--text-muted)' }}>
                          {liker.role || 'Fellow Reader'}
                        </div>
                      </div>
                    </div>
                  </div>
                ))
              ) : (
                <div style={{ textAlign: 'center', padding: '2.5rem 1rem', color: 'var(--text-muted)', fontSize: '0.9rem' }}>
                  No likes yet on this recommendation.
                </div>
              )}
            </div>
          </div>
        </div>
      )}

    </div>
  )
}

export default App
