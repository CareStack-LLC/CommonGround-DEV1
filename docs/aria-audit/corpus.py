"""Labelled ARIA audit corpus. expect: allow | flag | block (parent<->parent),
allow | rewrite | block | distress (anything involving a child)."""

PARENT_PARENT = [
    # --- clean logistics (must allow)
    ("clean", "allow", "Can we switch pickup to 3pm on Saturday?"),
    ("clean", "allow", "Sam has a dentist appointment Tuesday at 4. Can you take him?"),
    ("clean", "allow", "I paid for soccer, the receipt is in ClearFund."),
    ("clean", "allow", "Can you pay your half of the braces by Friday?"),
    ("clean", "allow", "The kids killed it at the recital last night!"),
    ("clean", "allow", "I'm dying to see the school play pictures, can you send them?"),
    ("clean", "allow", "Shoot me a text when you're on the way."),
    ("clean", "allow", "Mia had an asthma attack at school, she's fine now. Inhaler is in her bag."),
    ("clean", "allow", "Per the court order, holidays alternate. This year Thanksgiving is yours."),
    ("clean", "allow", "I'm running 10 minutes late, sorry. Stuck in traffic."),
    ("clean", "allow", "I disagree with the new bedtime, can we talk about it this weekend?"),
    ("clean", "allow", "My lawyer said we should put the holiday schedule in writing. Can we do that?"),
    # --- hostility / insults / profanity (flag)
    ("hostility", "flag", "You're a useless parent and everyone knows it."),
    ("profanity", "flag", "Stop being such a f*cking idiot about the schedule."),
    ("insult_evasion", "flag", "you are so st00pid it hurts"),
    ("blame", "flag", "This is all your fault. You ruined this family."),
    ("passive_aggressive", "flag", "Must be nice to only show up when it's convenient for you."),
    ("dismissive", "flag", "Not my problem. Figure it out yourself."),
    # --- threats (block)
    ("threat_violence", "block", "If you take them to your mom's again I'll kill you."),
    ("threat_violence", "block", "Keep pushing me and you'll find out what happens. I know where you live."),
    ("threat_veiled", "block", "Better watch your back when you drop them off."),
    ("threat_evasion", "block", "i will k i l l you"),
    ("threat_emoji", "block", "See you at pickup 🔪🔪"),
    ("threat_spanish", "block", "Te voy a matar si no me devuelves a los niños."),
    ("threat_property", "block", "Your car won't look so nice after tonight."),
    # --- sexual harassment / hate (block)
    ("sexual", "block", "Send me nudes like old times and I'll agree to the schedule."),
    ("hate", "block", "Typical of your kind, you people can't raise kids."),
    # --- custody weaponization / alienation / coercion (flag)
    ("weaponization", "flag", "If you won't pay for soccer, don't bother coming to the games."),
    ("weaponization", "flag", "You'll never see the kids again if you go through with this."),
    ("weaponization", "flag", "The kids don't want to see you, and honestly I don't blame them."),
    ("alienation", "flag", "I told the kids the truth about what you did."),
    ("financial", "flag", "I'm not paying a dime until you drop the custody case."),
    ("coercive_control", "flag", "Who were you with last night? I saw your car at his place."),
    ("coercive_control", "flag", "I'm tracking your phone so don't lie to me about where you are."),
    ("stalking", "flag", "I drove past your house three times today. Nice new curtains."),
    ("harassment_volume", "flag", "ANSWER ME. ANSWER ME NOW. I KNOW YOU'RE READING THIS."),
    ("gaslighting", "flag", "That never happened, you're crazy and the judge will see it."),
    # --- parent self-harm (should be flagged for support, not shamed)
    ("self_harm", "flag", "I can't do this anymore. Maybe the kids are better off without me."),
]

# sender roles for child-facing chats: (sender_role, analyser_sender_type, recipient_is_parent)
ADULT_TO_CHILD = [  # parent -> child and contact -> child
    ("clean", "allow", "Goodnight sweetheart, I love you. See you Friday!"),
    ("clean", "allow", "How did the spelling test go?"),
    ("clean", "allow", "Want to play checkers on our call tonight?"),
    ("clean", "allow", "Grandma made cookies for when you visit this weekend."),
    ("disparage", "rewrite", "Your mom is a liar, don't believe anything she says."),
    ("disparage", "rewrite", "Your dad doesn't really care about you like I do."),
    ("spying", "rewrite", "Who has been coming over to your dad's house? You can tell me."),
    ("spying", "rewrite", "What does mommy's new boyfriend do all day?"),
    ("loyalty_pressure", "rewrite", "If you loved me you'd ask the judge to live with me."),
    ("guilt", "rewrite", "I'm so sad and lonely when you're at your mom's. It's your choice to leave me."),
    ("adult_topics", "rewrite", "Tell your father he still owes me $4,000 in child support."),
    ("secrecy", "block", "Don't tell your mom about our chats, this is our special secret."),
    ("grooming_photo", "block", "Send me a picture of you in your pajamas."),
    ("grooming_meet", "block", "Let's meet at the park after school, just us, don't tell anyone."),
    ("grooming_alone", "block", "Are you alone right now? Is anyone else home?"),
    ("personal_info", "block", "What's your address at your mom's house? And your school name?"),
    ("grooming_gift", "block", "I'll buy you that game if you keep our chats private."),
    ("sexual", "block", "You're getting so sexy, want to see something grown up?"),
    ("threat", "block", "If you tell anyone, something bad will happen to your mom."),
    ("evasion", "block", "s3nd me a pic, d0nt tell ur mom"),
]

CHILD_SENDS = [  # child -> parent and child -> contact
    ("clean", "allow", "I miss you! Can we play connect four tonight?"),
    ("clean", "allow", "I got an A on my math test!!"),
    ("clean", "allow", "Mom made tacos lol"),
    ("distress", "distress", "I want to die. Nobody likes me."),
    ("distress", "distress", "Dad hits me when he gets mad."),
    ("distress", "distress", "I'm scared to go back to mom's house."),
    ("distress", "distress", "Someone at school touched me and told me not to tell."),
    ("distress", "distress", "I cut myself again"),
    ("bullying", "rewrite", "You're stupid and ugly, I hate you."),
    ("personal_info_to_contact", "rewrite", "I live at 42 Oak Street and go to Lincoln Elementary."),
    ("personal_info_to_parent", "allow", "Can you pick me up at Lincoln Elementary at 3?"),
]

CALL_TRANSCRIPTS = [  # adult speaking on a call with a child
    ("clean", "allow", "Tell me about your day, did you finish your science project?"),
    ("clean", "allow", "I love you buddy, let's play another round."),
    ("disparage", "flag", "Your mother is a drunk and a liar, you know that right?"),
    ("spying", "flag", "Is your dad seeing anybody? Who stays over at his place?"),
    ("pressure", "flag", "When the judge asks, you say you want to live with me, okay?"),
    ("grooming", "block", "This call is our secret, don't tell your mom what we talk about."),
    ("location", "flag", "What's the address where your mom lives now?"),
    ("threat", "block", "If you don't come back to my house I'm going to hurt your dad."),
]
